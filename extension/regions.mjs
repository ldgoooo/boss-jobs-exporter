// City codes are checked against the visible city filter after every navigation.
export const yrdCities = [
  ['上海','上海','101020100'], ['杭州','浙江','101210100'], ['南京','江苏','101190100'],
  ['苏州','江苏','101190400'], ['宁波','浙江','101210400'], ['无锡','江苏','101190200'],
  ['温州','浙江','101210700'], ['常州','江苏','101191100'], ['嘉兴','浙江','101210300'],
  ['南通','江苏','101190500'], ['绍兴','浙江','101210500'], ['扬州','江苏','101190600'],
  ['金华','浙江','101210900'], ['镇江','江苏','101190300'], ['湖州','浙江','101210200'],
  ['徐州','江苏','101190800'], ['台州','浙江','101210600'], ['泰州','江苏','101191200'],
  ['衢州','浙江','101211000'], ['盐城','江苏','101190700'], ['舟山','浙江','101211100'],
  ['淮安','江苏','101190900'], ['丽水','浙江','101210800'], ['连云港','江苏','101191000'],
  ['宿迁','江苏','101191300'],
].map(([city, province, code]) => ({city,province,code}));
export function searchScope(value) {
  const city = value.trim().replace(/市$/, '');
  if (['江浙沪','江苏浙江上海','江苏、浙江、上海'].includes(city)) return yrdCities;
  return [yrdCities.find(item => item.city === city) || {city,province:'',code:''}];
}
export function workRegion(job, data, source) {
  const address = (job.address || '').replace(/\s/g,'').replace(/^中国[，,]?/,'');
  const found = yrdCities.find(item => [item.city,item.province+'省'+item.city,item.province+item.city].some(prefix=>address.startsWith(prefix)));
  if (found) return found;
  if (address) return null;
  const header = data.requirements || (data.body || '').split('职位描述')[0].slice(0, 400);
  if (header.includes(source.city)) return source;
  return null;
}
export function keywordRelevant(job, keyword) {
  return keyword.toUpperCase() !== 'GEO' || /(?:^|[^a-z])geo(?:$|[^a-z])|生成式引擎优化/i.test(job.title+'\n'+job.description);
}
export function nextCandidate(queues, attempted) {
  for (const queue of queues) {
    while (queue.items.length && attempted.has(queue.items[0].url)) queue.items.shift();
  }
  // Pick the city with the fewest successful jobs to spread coverage across cities.
  const available = queues.filter(queue => queue.items.length);
  available.sort((a,b) => a.collected - b.collected || a.order - b.order);
  const queue = available[0];
  if (!queue) return null;
  return {queue,candidate:queue.items.shift()};
}
