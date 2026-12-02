import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {jobData, companyData, csv, jobColumns, canonical} from '../extension/data.mjs';
import {searchScope,yrdCities,workRegion,nextCandidate,keywordRelevant} from '../extension/regions.mjs';

test('job fields and unreadable salary', () => {
  const job = jobData({title:'AI工程师',salary:'30-50K·15薪',description:'负责开发',requirements:'苏州 5-10年 本科',company_url:'https://www.zhipin.com/gongsi/test.html?securityId=secret'}, 'https://www.zhipin.com/job_detail/a.html?secret=1');
  assert.equal(job.salary, '30-50K·15薪'); assert.equal(job.experience,'5-10年'); assert.equal(job.education,'本科');
  assert.equal(job.company_url, 'https://www.zhipin.com/gongsi/test.html');
  assert.equal(jobData({title:'测试',salary:'\ue030K',description:'职责'},job.url).salary_status,'missing_or_encoded');
  assert.throws(() => jobData({title:'已下线'},job.url));
});
test('company navigation is not treated as introduction', () => {
  const data = companyData({name:'测试公司 收藏',body:'测试公司\nD轮及以上 1000-9999人\n互联网\n公司简介\n招聘职位(126)\n公司简介\n一家科技公司。\n展开\n工商信息\n企业名称：测试科技有限公司\n注册资本：100万\n统一社会信用代码：123456\n公司地址\n苏州\n在招职位'}, 'https://www.zhipin.com/gongsi/test.html');
  assert.equal(data.name, '测试公司'); assert.equal(data.introduction,'一家科技公司。'); assert.equal(data.legal_name,'测试科技有限公司');
  assert.equal(data.size,'1000-9999人'); assert.equal(data.industry,'互联网'); assert.equal(data.credit_code,'123456');
});
test('CSV preserves multiline text and neutralizes formulas', () => {
  const value = csv([{title:'=1+1',description:'第一行\n第二行,"内容"'}],jobColumns);
  assert.ok(value.startsWith('\ufeff')); assert.ok(value.includes("\"'=1+1\"")); assert.ok(value.includes('第一行\n第二行,""内容""'));
});
test('extension is limited to BOSS, with no debugger or cookie permissions', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json',import.meta.url)));
  assert.deepEqual(manifest.host_permissions,['https://www.zhipin.com/*']);
  assert.deepEqual(manifest.permissions,['scripting','storage']);
  assert.throws(() => canonical('https://example.com/test'));
});
test('Yangtze River Delta scope covers 13 Jiangsu, 11 Zhejiang and Shanghai',()=>{
  const cities=searchScope('江浙沪');
  assert.equal(cities.length,25);assert.equal(new Set(cities.map(x=>x.city)).size,25);
  assert.equal(cities.filter(x=>x.province==='江苏').length,13);
  assert.equal(cities.filter(x=>x.province==='浙江').length,11);
  assert.equal(cities.filter(x=>x.province==='上海').length,1);
  assert.equal(searchScope('苏州市')[0].code,'101190400');
});
test('city balancing excludes duplicate jobs and uses workplace rather than company registration',()=>{
  const queues=[{order:0,collected:2,items:[{url:'duplicate'},{url:'a'}]},{order:1,collected:0,items:[{url:'b'}]}];
  assert.equal(nextCandidate(queues,new Set(['duplicate'])).candidate.url,'b');
  assert.equal(nextCandidate(queues,new Set(['duplicate'])).candidate.url,'a');
  const source=yrdCities.find(x=>x.city==='上海');
  assert.equal(workRegion({address:'江苏南京鼓楼区'}, {requirements:'上海'},source).city,'南京');
  assert.equal(workRegion({address:'广州市'}, {requirements:'广州'},source),null);
  assert.equal(workRegion({address:'绍兴越城区上海大学绍兴研究院'},{},source).city,'绍兴');
  assert.equal(workRegion({address:'广州天河区上海路'},{requirements:'上海'},source),null);
});
test('GEO relevance does not count geology substring matches',()=>{
  assert.ok(keywordRelevant({title:'GEO优化师',description:''},'GEO'));
  assert.ok(keywordRelevant({title:'内容运营',description:'负责生成式引擎优化'},'GEO'));
  assert.equal(keywordRelevant({title:'Geology Engineer',description:'Geologist'},'GEO'),false);
});
