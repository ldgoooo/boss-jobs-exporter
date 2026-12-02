// Serialized by chrome.scripting into its default ISOLATED world. No eval,
// page script injection, debugger, cookie access, or direct API requests.
export function pageAction({action, city, keyword}) {
  const visible = el => Boolean(el && el.getClientRects().length);
  const text = el => el?.innerText?.trim() || '';
  const first = selectors => selectors.map(s => text(document.querySelector(s))).find(Boolean) || '';
  const body = document.body?.innerText || '';
  const path = location.pathname;
  const account = [...document.querySelectorAll('a[href*="/web/geek/recommend"],.nav-figure,.nav-figure-con')].some(el => visible(el) && (text(el) || el.querySelector('img')));
  const login = path.startsWith('/web/user/') || (!account && [...document.querySelectorAll('a,button')].some(el => visible(el) && text(el) === '登录/注册'));
  const blocked = /\/web\/passport\/|\/captcha\//.test(path) || /访问过于频繁|请完成安全验证|拖动滑块|点击进行验证/.test(body);
  if (blocked) return {needs: 'verification', message: '页面要求安全验证或限制访问，已停止。请先在普通 Chrome 中处理。'};
  if (login) return {needs: 'login', message: '当前普通 Chrome 的 BOSS 页面需要登录。请在该页面完成登录后重新开始。'};
  const canonical = value => {const u = new URL(value, location.href); return u.origin + u.pathname;};
  const currentCity = () => first(['.city-label','.cur-city-label','.city-name']).replace(/市$/, '');
  const writeInput = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', {bubbles: true}));
    el.dispatchEvent(new Event('change', {bubbles: true}));
  };
  if (action === 'city_open') {
    if (currentCity() === city) return {done: true};
    const opener = [...document.querySelectorAll('.city-label,.cur-city-label,.city-select,.city-name')].find(visible);
    if (!opener) return {error: '未找到城市筛选，请先进入 BOSS 职位搜索页面。'};
    opener.click(); return {done: false, opened: true};
  }
  if (action === 'diagnostic') return {url:canonical(location.href), title:document.title, ready:document.readyState,
    cities:[...document.querySelectorAll('[class*="city"],[class*="location"],[class*="search"]')].filter(visible).slice(0,35).map(el=>({tag:el.tagName,class:el.className,text:text(el).slice(0,100)})),
    inputs:[...document.querySelectorAll('input')].map(el=>({placeholder:el.placeholder,visible:visible(el)}))};
  if (action === 'city_choose') {
    if (currentCity() === city) return {done: true};
    const dialog = [...document.querySelectorAll('.city-select-dialog,[class*="city-dialog"],[role="dialog"]')].find(visible);
    if (!dialog) return {pending: true};
    const options = [...dialog.querySelectorAll('a,button,li,span,div')].filter(el => visible(el) && text(el).replace(/市$/, '') === city);
    const option = options.find(el => ![...el.children].some(child => text(child) === text(el))) || options[0];
    if (option) {option.click(); return {pending: true};}
    const input = [...dialog.querySelectorAll('input')].find(el => visible(el) && /城市/.test(el.placeholder));
    if (input && input.value !== city) writeInput(input, city);
    return {pending: true};
  }
  if (action === 'search') {
    const field = [...document.querySelectorAll('input[placeholder="搜索职位、公司"]')].find(visible);
    const button = [...document.querySelectorAll('a,button')].find(el => visible(el) && text(el) === '搜索');
    if (!field || !button) return {error: '未找到职位搜索输入框或搜索按钮。'};
    writeInput(field, keyword); button.click(); return {done: true};
  }
  if (action === 'list') {
    const cards = [...document.querySelectorAll('.job-card-box,.job-card-wrapper,.job-list-box > li,.job-list > li')];
    const seen = new Set();
    const jobs = cards.flatMap(card => [...card.querySelectorAll('a[href*="/job_detail/"]')]).filter(a => new URL(a.href).hostname === 'www.zhipin.com')
      .map(a => ({url: canonical(a.href), navigation_url: a.href, title: text(a)})).filter(a => !seen.has(a.url) && seen.add(a.url));
    return {jobs, city: currentCity(), keyword: document.querySelector('input[placeholder="搜索职位、公司"]')?.value || '', empty: /暂无[^\n]*职位|没有[^\n]*职位|未找到[^\n]*职位|无相关职位/.test(body)};
  }
  if (action === 'job') {
    const anchors = [...document.querySelectorAll('a[href]')];
    const company = anchors.find(a => /\/gongsi\/[^/]+\.html/.test(a.href) && text(a));
    return {body, title: first(['.job-banner h1','.job-title h1','h1']),
      salary: first(['.job-banner .salary','.salary']), requirements: first(['.job-banner .text','.job-banner .info-primary']),
      description: first(['.job-sec-text','.job-detail .text','.job-detail-section .text']),
      address: first(['.job-location .location-address','.location-address']), recruiter: first(['.job-boss-info','.boss-info-attr']),
      company_name: text(company), company_url: company ? canonical(company.href) : '', company_navigation_url: company?.href || ''};
  }
  if (action === 'company') return {body, name: first(['.company-banner h1','.company-info h1','h1']), introduction: first(['.company-intro .text','.company-desc .text','.company-detail .text'])};
  if (action === 'scroll') {
    let el = document.querySelector('.job-list-box,.job-list-container,.search-job-result');
    while (el) {
      if (el.scrollHeight > el.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {el.scrollTo(0, el.scrollHeight); return {done: true};}
      el = el.parentElement;
    }
    window.scrollTo(0, document.body.scrollHeight); return {done: true};
  }
  if (action === 'next') {
    const candidates = [...document.querySelectorAll('.options-pages .next,.pagination-next,[aria-label="下一页"]'), ...[...document.querySelectorAll('a,button')].filter(el => text(el) === '下一页')];
    const button = candidates.find(el => visible(el) && !/disabled/.test(el.className) && el.getAttribute('aria-disabled') !== 'true' && !el.hasAttribute('disabled'));
    if (!button) return {done: false};
    button.click(); return {done: true};
  }
  return {error: '未知操作'};
}
