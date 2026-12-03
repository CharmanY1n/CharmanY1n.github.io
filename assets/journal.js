const chart = document.querySelector('.chart');
if (chart) {
  const controls = chart.querySelector('.switch');
  controls.hidden = false;
  controls.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const mode = button.dataset.mode;
    for (const option of controls.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    for (const row of chart.querySelectorAll('.barrow')) {
      const bar = row.querySelector('i');
      const value = bar.dataset[mode] + '%';
      bar.style.setProperty('--value', value);
      row.querySelector('b').textContent = value;
    }
    chart.querySelector('.chartnote').textContent = mode === 'hard'
      ? '硬标签示例 · 只有正确类别得到 1，其余类别均为 0。'
      : '软标签示例 · 预测概率最高的是猫，其他类别也保留了信号。';
  });
}

const toc = document.querySelector('.toc');
if (toc) {
  const sections = Array.from(document.querySelectorAll('.prose h2[id]'));
  if (sections.length) {
    const details = toc.querySelector('details');
    const nav = toc.querySelector('nav');
    const links = sections.map((section) => {
      const link = document.createElement('a');
      link.href = '#' + encodeURIComponent(section.id);
      link.textContent = section.textContent.trim();
      nav.append(link);
      return link;
    });
    const desktop = window.matchMedia('(min-width: 850px)');
    const setLayout = () => { details.open = desktop.matches; };
    setLayout();
    desktop.addEventListener('change', setLayout);
    toc.hidden = false;
    let ticking = false;
    const highlight = () => {
      let current = 0;
      sections.forEach((section, index) => {
        if (section.getBoundingClientRect().top <= 120) current = index;
      });
      links.forEach((link, index) => {
        if (index === current) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) { ticking = true; requestAnimationFrame(highlight); }
    }, {passive: true});
    highlight();
  }
}
