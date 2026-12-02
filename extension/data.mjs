export const clean = value => String(value || '').replace(/[\t \xa0]+/g, ' ').trim();
export function section(body, label, ends) {
  const start = body.indexOf(label);
  if (start < 0) return '';
  const tail = body.slice(start + label.length).replace(/^\s*[:：]?\s*/, '');
  const stops = ends.map(end => tail.indexOf(end)).filter(index => index >= 0);
  return clean(stops.length ? tail.slice(0, Math.min(...stops)) : tail);
}
export function canonical(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'www.zhipin.com') throw Error('仅支持 BOSS 直聘 HTTPS 页面');
  return url.origin + url.pathname;
}
export function jobData(data, url) {
  const body = data.body || '';
  let salary = clean(data.salary);
  if (!/\d/.test(salary) || /[\ue000-\uf8ff]/.test(salary)) salary = '';
  const header = data.requirements || body.split('职位描述')[0];
  const description = clean(data.description) || section(body, '职位描述', ['竞争力分析','BOSS 安全提示','公司介绍','工商信息']);
  if (!clean(data.title) || !description) throw Error('岗位页面缺少名称或描述，没有计为成功');
  return {
    url: canonical(url), title: clean(data.title), salary, salary_status: salary ? 'ok' : 'missing_or_encoded',
    experience: header.match(/\d+\s*-\s*\d+年|\d+年以上|经验不限|在校\/应届|应届生/)?.[0] || '',
    education: header.match(/博士|硕士|本科|大专|中专\/中技|高中|初中及以下|学历不限/)?.[0] || '',
    description, address: clean(data.address) || section(body, '工作地址', ['点击查看地图','更多职位']),
    recruiter: clean(data.recruiter), company_name: clean(data.company_name),
    company_url: data.company_url ? canonical(data.company_url) : '', status: 'ok', raw_text: body,
    collected_at: new Date().toISOString(),
  };
}
export const companyLabels = {
  legal_name:'企业名称', legal_representative:'法定代表人', established_date:'成立时间', company_type:'企业类型',
  business_status:'经营状态', registered_capital:'注册资本', registered_address:'注册地址', business_term:'营业期限',
  region:'所属地区', credit_code:'统一社会信用代码', approval_date:'核准日期', former_name:'曾用名',
  registration_authority:'登记机关', registered_industry:'所属行业', business_scope:'经营范围',
};
export function companyData(data, url) {
  const body = data.body || '';
  const result = {url: canonical(url), name: clean(data.name).replace(/收藏/g, '').trim(), status:'ok'};
  for (const [key,label] of Object.entries(companyLabels)) result[key] = section(body, label, [...Object.values(companyLabels).filter(x => x !== label),'公司地址','在招职位','高管介绍']);
  const intro = body.includes('公司简介') ? '公司简介' + body.slice(body.lastIndexOf('公司简介') + 4) : '';
  result.introduction = clean(data.introduction) || section(intro, '公司简介', ['展开','收起','公司相册','获得荣誉','人才发展','工商信息']);
  if (!result.name || !(result.legal_name || result.introduction)) throw Error('公司页面缺少名称或介绍，没有计为成功');
  const banner = body.split('公司简介')[0];
  result.financing = banner.match(/D轮及以上|Pre-[A-F]轮|[A-F]\+?轮|天使轮|种子轮|已上市|不需要融资|未融资/)?.[0] || '';
  result.size = banner.match(/\d+\s*-\s*\d+人|\d+人以上|少于\d+人/)?.[0] || '';
  result.industry = result.size ? clean(banner.slice(banner.indexOf(result.size) + result.size.length)).split('\n')[0] : '';
  result.addresses = section(body, '公司地址', ['在招职位','推荐公司','高管介绍']);
  result.benefits = section(body, '工作时间及福利', ['招聘Boss','企业服务热线']);
  const count = body.match(/(\d+)\s*在招职位|招聘职位\s*[（(](\d+)[）)]/);
  result.open_job_count = count ? Number(count[1] || count[2]) : null;
  result.raw_text = body; result.collected_at = new Date().toISOString();
  return result;
}
export const jobColumns = {title:'岗位名称', salary:'薪资', experience:'工作经验', education:'学历', address:'工作地址',
  work_city:'工作城市', province:'工作省市', search_city:'搜索城市',
  description:'职位描述', recruiter:'招聘者', company_name:'公司名称', company_url:'公司链接', company_status:'公司采集状态',
  url:'岗位链接', salary_status:'薪资读取状态', collected_at:'采集时间'};
export const companyColumns = {name:'公司简称', ...companyLabels, industry:'行业', size:'规模', financing:'融资阶段',
  introduction:'公司简介', open_job_count:'在招数量', addresses:'办公地址', benefits:'工作时间及福利', url:'公司链接', collected_at:'采集时间'};
export function csv(rows, columns) {
  const cell = value => {
    let text = value == null ? '' : String(value);
    if (/^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };
  return '\ufeff' + [Object.values(columns), ...rows.map(row => Object.keys(columns).map(key => row[key]))].map(row => row.map(cell).join(',')).join('\r\n');
}
export function safeError(error) {return String(error.message || error).replace(/https?:\/\/[^\s"']+/g, url => {try {return canonical(url);} catch {return '[页面链接]';}}).slice(0, 500);}
