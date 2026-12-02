import {pageAction} from './page-actions.mjs';
import {canonical, jobData, companyData, csv, jobColumns, companyColumns, safeError} from './data.mjs';
import {searchScope, workRegion, nextCandidate, keywordRelevant} from './regions.mjs';

const $ = id => document.getElementById(id);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let result = {jobs:[], companies:[], errors:[], status:'idle'};
let running = false, cancelled = false, listingId = null, workerId = null;
let phase = '';
const preparedParams = new URLSearchParams(location.search);
const preparedId = preparedParams.get('request_id');
class NeedsAttention extends Error {}

function checkStop() {if (cancelled) throw new NeedsAttention('你已停止采集，已完成的结果仍可导出。');}
function render() {
  $('start').disabled = running; $('stop').disabled = !running;
  $('resume').disabled = running || !result.checkpoint || result.status === 'complete';
  for (const el of document.querySelectorAll('form input')) el.disabled = running;
  for (const el of document.querySelectorAll('[data-export]')) el.disabled = el.dataset.export === 'json' ? !result.query : !result.jobs.length;
  const names = {idle:'尚未开始', running:'采集中', complete:'已达到目标数量', partial:'已结束，数量不足', needs_attention:'已停止，需要处理', interrupted:'上次采集已中断'};
  $('status').textContent = (names[result.status] || result.status) + ` · ${result.jobs.length}/${result.query?.limit || 0} 条岗位 · ${result.companies.length} 家公司`;
  $('detail').textContent = result.stop_reason || result.progress || (running ? '页面会依次读取并保存，请保持此页打开。' : '建议先采集 1 条，确认结果后再增加数量。');
  $('errors').textContent = result.errors.map(x => x.error).join('\n');
  $('rows').replaceChildren(...result.jobs.map(job => {
    const row = document.createElement('tr');
    for (const key of ['title','company_name','salary','experience','education']) {
      const cell = document.createElement('td');
      if (key === 'title') {const a = document.createElement('a'); a.href = job.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = job[key]; cell.append(a);}
      else cell.textContent = job[key] || '—';
      row.append(cell);
    }
    return row;
  }));
}
async function save() {
  result.collected_count = result.jobs.length; render();
  try {await chrome.storage.local.set({result});}
  catch {throw new NeedsAttention('本机保存空间不足，请先导出此页已有结果。');}
}
async function call(tabId, action, extra = {}) {
  checkStop();
  let outputs;
  try {outputs = await chrome.scripting.executeScript({target:{tabId}, world:'ISOLATED', func:pageAction, args:[{action,...extra}]});}
  catch(error) {if (/No tab with id/.test(String(error))) throw new NeedsAttention('采集标签页已关闭，请点击“继续上次采集”恢复。'); throw error;}
  const data = outputs[0]?.result;
  if (!data) throw Error('页面未返回内容');
  if (data.needs) {await chrome.tabs.update(tabId, {active:true}); throw new NeedsAttention(data.message);}
  if (data.error) throw Error(data.error);
  return data;
}
async function waitTab(tabId) {
  let stable = '', same = 0;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    checkStop(); const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete' && tab.url?.startsWith('https://www.zhipin.com/')) {
      same = stable === tab.url ? same + 1 : 0; stable = tab.url;
      if (same >= 2) return;
    } else same = 0;
    await wait(400);
  }
  throw new NeedsAttention('页面持续加载或跳转，已停止。请检查普通 Chrome 中该页面能否正常打开。');
}
async function read(tabId, action, ready, timeout = 20000, extra = {}) {
  const deadline = Date.now() + timeout;
  let error;
  while (Date.now() < deadline) {
    checkStop();
    try {const data = await call(tabId, action, extra); if (ready(data)) return data;}
    catch (e) {if (e instanceof NeedsAttention) throw e; error = e;}
    await wait(600);
  }
  throw Error(error ? safeError(error) : '页面未加载出预期内容，可能页面结构已变化。');
}
async function navigateWorker(url) {
  canonical(url); checkStop(); await wait(3000);
  if (workerId == null) workerId = (await chrome.tabs.create({url,active:false})).id;
  else await chrome.tabs.update(workerId, {url});
  await waitTab(workerId);
}
async function prepareSearch(source) {
  phase = '打开搜索页';
  const city = source.city;
  const direct = result.scope.length > 1 && source.code;
  const url = direct ? `https://www.zhipin.com/web/geek/jobs?${new URLSearchParams({query:result.query.keyword,city:source.code})}` : 'https://www.zhipin.com/web/geek/jobs';
  await wait(3000); checkStop();
  if (listingId == null) listingId = (await chrome.tabs.create({url, active:false})).id;
  else await chrome.tabs.update(listingId,{url});
  await waitTab(listingId);
  if (direct) return await read(listingId,'list', data=>data.city === city && data.keyword === result.query.keyword && (data.jobs.length || data.empty),30000);
  phase = '选择城市';
  let opened;
  try {opened = await read(listingId, 'city_open', data=>data.done || data.opened, 20000, {city});}
  catch (error) {try {result.diagnostics = await call(listingId,'diagnostic');} catch {} throw error;}
  if (!opened.done) {
    let done = false;
    for (let i = 0; i < 20; i++) {
      const selected = await call(listingId, 'city_choose', {city});
      if (selected.done) {done = true; break;}
      await wait(500);
    }
    if (!done) throw Error(`未能在城市筛选中选择“${city}”，已停止。`);
  }
  phase = '搜索关键词';
  await call(listingId, 'search', {keyword:result.query.keyword});
  await wait(1500);
  const listing = await read(listingId, 'list', data => data.jobs.length || data.empty);
  if (listing.city !== city || listing.keyword !== result.query.keyword) throw Error('城市或关键词未生效，已停止。');
  return listing;
}
async function advanceListing(listing) {
  const before = new Set(listing.jobs.map(job=>job.url));
  await call(listingId,'scroll'); await wait(2500);
  let next = await call(listingId,'list');
  if (!next.jobs.some(job=>!before.has(job.url))) {
    if (!(await call(listingId,'next')).done) return null;
    next = await read(listingId,'list', data=>data.jobs.some(job=>!before.has(job.url)) || data.empty);
  }
  return next.jobs.some(job=>!before.has(job.url)) ? next : null;
}
async function run(query, resume = false) {
  if (running) return;
  running = true; cancelled = false; listingId = workerId = null;
  if (!resume) result = {query, request_id:preparedId || crypto.randomUUID(), scope:searchScope(query.city), started_at:new Date().toISOString(), status:'running', jobs:[], companies:[], errors:[], searches:[],checkpoint:{queues:[]}};
  else {result.status='running'; result.stop_reason=''; result.resumed_at=new Date().toISOString();}
  const queues = result.checkpoint?.queues || [];
  const attempted = new Set([...result.jobs.map(job=>job.url), ...result.errors.filter(row=>row.kind === 'job').map(row=>row.job_url)]);
  const companies = new Map(result.companies.map(company=>[company.url,company]));
  const checkpoint = async () => {
    // Navigation tokens remain in memory; checkpoints only contain public URLs.
    result.checkpoint = {queues:queues.map(queue=>({...queue,items:queue.items.map(item=>({...item,navigation_url:item.url}))}))};
    await save();
  };
  const refill = async queue => {
    if (queue.exhausted || queue.pages >= 30) return false;
    result.progress=`继续检索 ${queue.source.city}；已采集 ${result.jobs.length}/${query.limit} 条。`; render();
    let listing = await prepareSearch(queue.source);
    for (let page=1; page<=Math.min(queue.pages+1,30); page++) {
      const seen = new Set(queue.seen);
      const fresh = listing.jobs.filter(job=>!seen.has(job.url));
      if (fresh.length) {queue.items.push(...fresh); queue.seen.push(...fresh.map(job=>job.url)); queue.pages=Math.max(queue.pages,page); return true;}
      listing = await advanceListing(listing);
      if (!listing) {queue.exhausted=true; return false;}
    }
    queue.exhausted=true; return false;
  };
  try {
    await checkpoint();
    for (const [order,source] of result.scope.entries()) {
      if (queues.some(queue=>queue.source.city === source.city)) continue;
      result.progress=`检索城市 ${order+1}/${result.scope.length}：${source.province} ${source.city}，关键词 ${query.keyword}。`; render();
      const listing = await prepareSearch(source);
      queues.push({source,order,items:listing.jobs,seen:listing.jobs.map(job=>job.url),pages:1,collected:0,exhausted:listing.empty && !listing.jobs.length});
      result.searches.push({city:source.city,province:source.province,first_page_candidates:listing.jobs.length,at:new Date().toISOString()});
      await checkpoint();
    }
    let stop = '搜索结果已结束或没有更多新岗位。';
    while (result.jobs.length < query.limit) {
      checkStop();
      const picked = nextCandidate(queues,attempted);
      if (!picked) {
        let found=false;
        for (const queue of [...queues].sort((a,b)=>a.collected-b.collected || a.order-b.order)) {
          if (await refill(queue)) {found=true; break;}
          await checkpoint();
        }
        if (!found) break;
        continue;
      }
      const {queue,candidate}=picked;
      result.progress=`读取 ${queue.source.province} ${queue.source.city}：${candidate.title || '岗位详情'}；已完成 ${result.jobs.length}/${query.limit} 条。`; render();
        try {
          phase = '读取岗位详情';
          await navigateWorker(candidate.navigation_url);
          const data = await read(workerId, 'job', item => item.title && (item.description || item.body?.includes('职位描述')));
          const job = jobData(data, candidate.url);
          job.search_city=queue.source.city;
          const region=workRegion(job,data,queue.source);
          if (result.scope.length>1 && !region) throw Error('未能从岗位工作地址或岗位抬头确认江浙沪工作地点，未计入结果。');
          job.work_city=region?.city || queue.source.city; job.province=region?.province || queue.source.province;
          if (!keywordRelevant(job,query.keyword)) throw Error('岗位名称和职责未明确包含 GEO / 生成式引擎优化，未计入结果。');
          if (job.company_url) {
            if (!companies.has(job.company_url)) {
              phase = '读取公司资料';
              await navigateWorker(data.company_navigation_url);
              const info = await read(workerId, 'company', item => item.name && (item.body?.includes('工商信息') || item.introduction));
              const company = companyData(info, job.company_url);
              companies.set(job.company_url, company); result.companies.push(company);
            }
            job.company_name = companies.get(job.company_url).name; job.company_status = 'ok';
          } else job.company_status = 'not_disclosed';
          result.jobs.push(job); queue.collected++; attempted.add(candidate.url);
        } catch (error) {
          if (error instanceof NeedsAttention) {queue.items.unshift(candidate); throw error;}
          attempted.add(candidate.url);
          result.errors.push({kind:'job',job_url:candidate.url,search_city:queue.source.city,error:safeError(error),at:new Date().toISOString()});
        }
        await checkpoint();
    }
    if (result.jobs.length >= query.limit) {stop='已达到目标数量。'; result.checkpoint=null;}
    result.status = result.jobs.length >= query.limit ? 'complete' : 'partial'; result.stop_reason = stop;
  } catch (error) {result.status = 'needs_attention'; result.stop_reason = `${phase}：${safeError(error)}`;}
  finally {
    running = false; result.finished_at = new Date().toISOString();
    result.progress='';
    try {if (result.status==='complete') await save(); else await checkpoint();} catch (error) {result.stop_reason = safeError(error); render();}
  }
}
$('form').addEventListener('submit', event => {
  event.preventDefault();
  const query = {keyword:$('keyword').value.trim(),city:$('city').value.trim().replace(/市$/, ''),limit:Number($('limit').value)};
  if (!query.keyword || !query.city || !Number.isInteger(query.limit) || query.limit < 1 || query.limit > 500) return;
  run(query);
});
$('resume').addEventListener('click',()=>{if(result.checkpoint) run(result.query,true);});
$('stop').addEventListener('click', () => {cancelled = true; $('stop').disabled = true; $('detail').textContent = '正在停止，保留已完成结果…';});
for (const button of document.querySelectorAll('[data-export]')) button.addEventListener('click', () => {
  const type = button.dataset.export;
  const content = type === 'json' ? JSON.stringify(result, null, 2) : csv(result[type], type === 'jobs' ? jobColumns : companyColumns);
  const url = URL.createObjectURL(new Blob([content], {type:type === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8'}));
  const a = document.createElement('a'); a.href = url; a.download = `boss-${type}-${Date.now()}.${type === 'json' ? 'json' : 'csv'}`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
});
const stored = await chrome.storage.local.get('result');
if (stored.result) {
  result = stored.result;
  if(result.query){$('keyword').value=result.query.keyword;$('city').value=result.query.city;$('limit').value=result.query.limit;}
  if (result.scope?.length>1) {
    for (const job of result.jobs) {
      const source=result.scope.find(item=>item.city===job.search_city);
      const region=source && workRegion(job,{body:job.raw_text},source);
      if(region){job.work_city=region.city;job.province=region.province;}
    }
    await chrome.storage.local.set({result});
  }
  if (result.status === 'running') {result.status = 'interrupted'; result.stop_reason = '采集页曾被关闭或刷新，已保留之前保存的结果。';}
}
// A skill can prepare parameters via a URL. Opening it never starts collection.
if(preparedParams.has('keyword')) $('keyword').value=preparedParams.get('keyword');
if(preparedParams.has('city')) $('city').value=preparedParams.get('city');
if(preparedParams.has('limit') && /^\d+$/.test(preparedParams.get('limit'))) $('limit').value=preparedParams.get('limit');
render();
