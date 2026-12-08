---
layout: post
title: 大模型 API 的这些后缀，到底有什么区别？
date: 2026-12-08 00:00:00 +0800
categories:
- AI
topic: 模型 API
description: 用请求、响应与流式示例对比 OpenAI、Claude、Gemini 和 Qwen，并整理 Base URL 的填写规则。
---

最近调用各家的模型 API 有点多。接 OpenAI 时看到 `/v1/chat/completions` 和 `/v1/responses`，换到 Claude 成了 `/v1/messages`，到了 Gemini，URL 里甚至还带个冒号。再接上 Qwen，熟悉的 `chat/completions` 又出现了。

我起初想把这些路径记下来，后来发现顺着一次请求看更管用。**输入怎么组织？输出去哪儿取？流式响应怎么读？** 顺手把 Base URL 也理一遍，下次换模型或换服务商时，可以先看出哪些代码要跟着改。

## OpenAI `/v1/completions`，从一段提示词开始

早期的 Completions 接口接收 `prompt`，让模型每次预测一个后续 token，再把生成的 token 接回去继续预测。下面是当时 `POST /v1/completions` 的请求体，响应文本一般从 `choices[0].text` 读取。示例中的 `gpt-3.5-turbo-instruct` 已于 2026 年 9 月下线，这里保留它来说明旧接口的格式。 [OpenAI Completions API](https://developers.openai.com/api/reference/resources/completions/methods/create) · [OpenAI 模型下线记录](https://developers.openai.com/api/docs/deprecations)

```json
{
  "model": "gpt-3.5-turbo-instruct",
  "prompt": "Translate into Chinese: Hello, how are you?\nChinese:"
}
```

想把它用成聊天助手，应用要自己把对话历史格式化，再留一个 `Assistant:` 让它接着写。

```text
System: You are a helpful assistant.
User: Hello.
Assistant: Hi, how can I help?
User: Explain API endpoints.
Assistant:
```

这里的 `System:` 和 `User:` 都是应用写进提示词的字符，API 并没有给它们独立的角色字段。拼接规则、轮次边界都要由应用维护。当输入里还要放图片，或者输出里需要表达「调用这个函数，用这些参数」，纯文本约定就会越来越难维护。

## OpenAI `/v1/chat/completions`，把对话放进 `messages`

Chat Completions 给每轮对话一个明确的角色。`user` 表示用户输入，`assistant` 可以带回模型之前的回复，`tool` 用来传回工具执行结果。应用指令也作为消息传入，具体用 `system` 还是 `developer` 要看模型文档。下面用同一个简单的翻译任务。 [OpenAI Chat Completions API](https://developers.openai.com/api/reference/resources/chat)

```json
{
  "model": "gpt-5-mini",
  "messages": [
    {"role": "developer", "content": "只返回译文。"},
    {"role": "user", "content": "把 Hello, how are you? 翻译成中文。"}
  ]
}
```

普通文本回复通常读 `choices[0].message.content`。开了 `stream: true` 后，接口通过 SSE（Server-Sent Events）分批返回数据。收到 `data` 里的 JSON 后，从 `choices[0].delta.content` 取出新增文本。有的 chunk 只带角色、结束原因或用量，代码要允许 `choices` 为空或文本字段缺失。下面是一条简化的文本增量。 [OpenAI Chat Completions API](https://developers.openai.com/api/reference/resources/chat)

```text
data: {"choices":[{"delta":{"content":"你好"}}]}
```

图片输入和函数调用在支持的模型上也可以用这个接口。多轮对话一般由应用把需要的历史随 `messages` 传回去。 [OpenAI API 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses)

## OpenAI `/v1/responses`，一次请求可以产出多个条目

`responses` 接收的 `input` 可以直接是一段文本，也可以是一组带类型的输入条目。应用指令可以放在 `instructions`，可用工具则通过 `tools` 声明。下面让模型联网查资料。 [OpenAI 联网搜索文档](https://developers.openai.com/api/docs/guides/tools-web-search)

```json
{
  "model": "gpt-6.2-astra",
  "input": "查阅 OpenAI 官方文档，用两句话解释 Chat Completions 和 Responses 的区别，并附来源。",
  "tools": [{"type": "web_search"}]
}
```

这里真正变化的是响应的形状。一次调用的 `output` 数组里，可以先有一个 `web_search_call`，再有一个 `message`。在支持的场景里，还可能出现 `function_call` 或 `reasoning` 条目。只想拿文本时，可以用 OpenAI SDK 提供的 `response.output_text`。直接读 HTTP 返回的 JSON 时，遍历 `output` 中的 `message` 条目，再取其中类型为 `output_text` 的内容。第一个条目可能是工具调用，写死 `output[0]` 容易取错。 [OpenAI API 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses)

工具也有两种常见情况。`web_search` 这类托管工具由服务端执行。自定义函数一般由应用收到 `function_call` 后执行，再通过 `function_call_output` 把结果传回去。多轮交互可以用 `previous_response_id` 引用上一轮，流式文本则从 `response.output_text.delta` 事件里读。 [OpenAI API 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses) · [Responses 流式事件](https://developers.openai.com/api/reference/resources/responses/streaming-events)

## Claude `/v1/messages`，把内容拆成 block

Claude 原生接口同样用 `messages` 表示对话，应用指令单独放在顶层 `system` 字段。直接发 HTTP 请求时，可以用 `Authorization: Bearer` 传 API Key，并带上 `anthropic-version`，例如 `2026-10-21`。旧代码里也常见 `x-api-key`。 [Claude Messages API](https://platform.claude.com/docs/en/api/messages/create) · [Claude API 请求头](https://platform.claude.com/docs/en/api/overview)

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 1024,
  "system": "只返回译文。",
  "messages": [
    {"role": "user", "content": "把 Hello, how are you? 翻译成中文。"}
  ]
}
```

请求里的纯文本 `content` 可以简写成字符串，响应里的 `content` 则是一个 block 数组。`content[0].text` 只适合第一个 block 恰好是文本的情况。通用一点的写法是收集所有 `type: "text"` 的 block。调用工具时，Claude 用 `tool_use` 和 `tool_result` 两种内容块来表达调用和结果。 [Claude Messages API](https://platform.claude.com/docs/en/api/messages)

流式返回用带名字的 SSE 事件。收到 `content_block_delta` 后，还要看 `delta.type`，是 `text_delta` 才把 `delta.text` 拼到文本里。下面是一个简化的文本增量事件。 [Claude 流式文档](https://platform.claude.com/docs/en/build-with-claude/streaming)

```text
event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"你好"}}
```

## Gemini `:generateContent`，在 URL 里选模型和方法

Gemini 原生生成接口把模型写进路径。以 `POST /v1beta/models/gemini-3.8-flash:generateContent` 为例，`v1beta` 是 API 版本，`models/gemini-3.8-flash` 是模型资源，`:generateContent` 是对这个资源执行的方法。 [Gemini 生成 API](https://aistudio.google.com/api-reference/generate-content) · [Gemini API 版本说明](https://aistudio.google.com/api-reference/api-versions)

```json
{
  "systemInstruction": {"parts": [{"text": "只返回译文。"}]},
  "contents": [
    {
      "role": "user",
      "parts": [{"text": "把 Hello, how are you? 翻译成中文。"}]
    }
  ]
}
```

`contents` 里的每一项是一轮，`parts` 是这一轮里的文本、图片或函数调用等内容。上一轮模型回复的角色叫 `model`。读取文本时，查看所选 `candidate` 的 `content.parts` 并收集文本。流式调用可以用 `:streamGenerateContent?alt=sse` 接收 SSE 响应。 [Gemini 生成 API](https://aistudio.google.com/api-reference/generate-content)

## Qwen 在阿里云百炼上的两种调用方式

拿 `qwen-plus` 做例子，用同一个模型就能看到两套请求格式。下面的 URL 都以北京地域为例。把 `{WorkspaceId}` 换成自己的业务空间 ID，API Key 和域名要对应同一个地域。 [百炼文本生成 API 总览](https://help.aliyun.com/zh/model-studio/qwen-api-reference)

### OpenAI 兼容的 Chat Completions

已有 OpenAI Python SDK 代码时，可以复用 `client.chat.completions.create()`，换成百炼的 Base URL、API Key 和模型 ID。下面的示例从环境变量读取业务空间 ID 和 API Key，然后向 `/compatible-mode/v1/chat/completions` 发请求。 [百炼 OpenAI Chat 兼容文档](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)

```python
import os
from openai import OpenAI

workspace_id = os.environ["DASHSCOPE_WORKSPACE_ID"]
client = OpenAI(
    api_key=os.environ["DASHSCOPE_API_KEY"],
    base_url=f"https://{workspace_id}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
)

response = client.chat.completions.create(
    model="qwen-plus",
    messages=[{"role": "user", "content": "把 Hello, how are you? 翻译成中文。"}],
)
print(response.choices[0].message.content)
```

### 百炼原生 DashScope API

用原生 HTTP 接口时，纯文本模型的请求地址如下，鉴权用 `Authorization: Bearer` 和百炼 API Key。这里的 `messages` 放在 `input` 下。设为 `result_format: "message"` 时，普通文本可从 `output.choices[0].message.content` 读取。多模态模型可能要走 `multimodal-generation`，先按模型文档选路径。 [DashScope API 参考](https://help.aliyun.com/zh/model-studio/qwen-api-via-dashscope)

```text
POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/text-generation/generation
```

```json
{
  "model": "qwen-plus",
  "input": {
    "messages": [
      {"role": "user", "content": "把 Hello, how are you? 翻译成中文。"}
    ]
  },
  "parameters": {"result_format": "message"}
}
```

所以看到 `/chat/completions` 时，可以先把它理解成一种接口格式。Qwen 能用这套格式，Gemini 也有兼容入口。要用 `/responses`、工具调用或厂商扩展字段时，再确认该服务支持哪些端点、参数和模型组合。 [Gemini OpenAI 兼容文档](https://aistudio.google.com/docs/openai) · [百炼文本生成 API 总览](https://help.aliyun.com/zh/model-studio/qwen-api-reference)

## 还有两个常用接口

- `POST /v1/embeddings` 把文本转成向量。例如请求体为 `{"model":"text-embedding-3-large","input":"大模型 API 的区别"}`，向量在 `data[0].embedding`。做 RAG 时，可以先给文档切片生成向量，查询时再把问题向量化，用相似度找相关片段。 [OpenAI Embeddings API](https://developers.openai.com/api/reference/resources/embeddings/methods/create)
- `GET /v1/models` 可以查看当前 API 凭证下服务返回的模型 ID，适合排查模型名。模型出现在列表里之后，还要看它支持哪些端点和功能。 [OpenAI List Models API](https://developers.openai.com/api/reference/resources/models/methods/list)

## 实际配置时，Base URL 填到哪里？

我现在先确认**客户端会追加哪段路径**。比如 OpenAI Python SDK 的 `client.chat.completions.create()` 会追加 `/chat/completions`，`client.responses.create()` 会追加 `/responses`。自己用 HTTP 发请求时，则直接写完整的 URL。 [OpenAI API 迁移指南](https://developers.openai.com/api/docs/guides/migrate-to-responses) · [百炼 OpenAI Chat 兼容文档](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)

| Chat Completions 服务 | SDK 的 `base_url` | HTTP 请求的完整 URL |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `https://api.openai.com/v1/chat/completions` |
| 百炼（北京） | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions` |
| Gemini 兼容入口 | `https://generativelanguage.googleapis.com/v1beta/openai/` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` |

第三方客户端对 `Base URL`、`Endpoint` 这些字段的定义可能不同，拿它实际发出的 URL 对照文档最直接。如果看到 `/chat/completions/chat/completions`，通常就是把完整地址填进了会自动追加路径的配置项。

最后留一个我自己常用的检查顺序。先看 API 版本和端点，比如 `/v1/responses`，再看请求选的是哪个模型。OpenAI 可以在同一个 `v1` 下增加 `/responses`，Claude 则用 `anthropic-version` 请求头选择 API 版本。模型 ID 决定这次调用交给哪个模型，也关系到支持的输入类型、上下文长度和工具。把这些对齐后，我通常先跑一条最短的纯文本请求，看到预期的响应，再接流式和工具调用。
