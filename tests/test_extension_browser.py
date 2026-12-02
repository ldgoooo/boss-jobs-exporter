"""Load the actual extension in a temporary browser against a simulated BOSS site."""
import os
import re
import tempfile
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
COMPANY = """<!doctype html><meta charset=utf-8><div class=company-banner><h1>测试公司 收藏</h1>
<div>D轮及以上 1000-9999人</div><div>互联网</div></div><a>公司简介</a><a>招聘职位(126)</a>
<h3>公司简介</h3><p>一家科技服务公司。</p><a>展开</a><h3>工商信息</h3>
<ul><li>企业名称：测试科技有限公司</li><li>法定代表人：测试代表</li><li>注册资本：100万</li>
<li>统一社会信用代码：123456789</li><li>经营范围：软件开发</li></ul><h3>公司地址</h3>苏州测试路1号<h3>在招职位</h3>"""
LISTING = """<!doctype html><meta charset=utf-8><a href=/web/geek/recommend>测试用户</a>
<div class=city-label style="display:none">北京</div><div class=city-select-dialog hidden><button id=choose>苏州</button></div>
<input placeholder="搜索职位、公司"><button id=search>搜索</button><ul class=job-list-box></ul>
<script src=/fixture.js></script>"""
SCRIPT = """setTimeout(()=>document.querySelector('.city-label').style.display='block',1800);
document.querySelector('.city-label').onclick=()=>document.querySelector('.city-select-dialog').hidden=false;
document.querySelector('#choose').onclick=()=>{document.querySelector('.city-label').innerText='苏州';document.querySelector('.city-select-dialog').hidden=true};
document.querySelector('#search').onclick=()=>{document.querySelector('.job-list-box').innerHTML=[1,2,3].map(i=>`<li class=job-card-wrapper><a href='/job_detail/job${i}.html?securityId=do-not-export'>AI工程师${i}</a></li>`).join('')};"""


class ExtensionBrowserTests(unittest.TestCase):
    def test_real_extension_csp_quantity_city_and_company_dedupe(self):
        with sync_playwright() as playwright, tempfile.TemporaryDirectory() as profile:
            executable = os.environ.get("BOSS_TEST_CHROME") or playwright.chromium.executable_path
            if not Path(executable).is_file():
                cached = sorted((Path.home() / "Library/Caches/ms-playwright").glob(
                    "chromium-*/chrome-mac-*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
                if not cached:
                    self.skipTest("需要 Playwright Chromium / Chrome for Testing，执行 playwright install chromium")
                executable = str(cached[-1])
            extension = str(ROOT / "extension")
            with playwright.chromium.launch_persistent_context(
                profile, executable_path=executable, headless=True, chromium_sandbox=True,
                args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
                ignore_default_args=["--disable-extensions"],
            ) as context:
                visits = []
                needs_login = False
                tab_events = []
                def watch(tab):
                    tab_events.append(('open', tab.url))
                    tab.on('close', lambda: tab_events.append(('close', tab.url)))
                    tab.on('framenavigated', lambda frame: tab_events.append(('nav',frame.url)) if frame == tab.main_frame else None)
                context.on('page', watch)

                def fulfill(route):
                    path = route.request.url.split("?", 1)[0].replace("https://www.zhipin.com", "")
                    visits.append(path)
                    headers = {"Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'"}
                    if path == "/fixture.js":
                        route.fulfill(body=SCRIPT, content_type="application/javascript; charset=utf-8", headers=headers)
                    elif path.startswith("/web/geek/jobs"):
                        route.fulfill(body='<meta charset=utf-8><a href=/web/user/>登录/注册</a>' if needs_login else LISTING, content_type="text/html; charset=utf-8", headers=headers)
                    elif path.startswith("/job_detail/"):
                        number = path.split("job")[-1].split(".")[0]
                        html = f'''<!doctype html><meta charset=utf-8><div class=job-banner><h1>AI工程师{number}</h1><div class=salary>30-50K·15薪</div><div class=text>苏州 5-10年 本科</div></div>
                          <a href=/gongsi/company.html>测试公司</a><h3>职位描述</h3><div class=job-sec-text>负责AI开发，精通Python。</div><div class=location-address>苏州测试路1号</div>'''
                        route.fulfill(body=html, content_type="text/html; charset=utf-8", headers=headers)
                    elif path == "/gongsi/company.html":
                        route.fulfill(body=COMPANY, content_type="text/html; charset=utf-8", headers=headers)
                    else:
                        route.fulfill(status=404, body="Unexpected request")

                context.route("https://www.zhipin.com/**", fulfill)
                worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker", timeout=15000)
                extension_id = worker.url.split("/")[2]
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                request_id='12345678-1234-4234-8234-123456789abc'
                page.goto(f"chrome-extension://{extension_id}/collector.html?keyword=AI&city=苏州&limit=2&request_id={request_id}")
                self.assertEqual(page.locator('#limit').input_value(),'2')
                self.assertIn('尚未开始',page.locator('#status').inner_text())
                # A tab created by the extension can begin its first request before
                # Playwright attaches routing. Stage that request through about:blank
                # only in the test, so the simulated site never contacts real BOSS.
                page.evaluate("""() => {
                  const create = chrome.tabs.create.bind(chrome.tabs);
                  chrome.tabs.create = async options => {
                    const tab = await create({...options, url:'about:blank'});
                    await new Promise(resolve=>setTimeout(resolve,500));
                    return await chrome.tabs.update(tab.id,{url:options.url});
                  };
                }""")
                page.locator("#limit").fill("2")
                page.locator("#start").click()
                page.locator('#status').filter(has_text=re.compile('已达到目标数量|需要处理')).wait_for(timeout=45000)
                status = page.locator("#status").inner_text()
                detail = page.locator("#detail").inner_text()
                self.assertIn("已达到目标数量", status, detail + "\n" + "\n".join(errors) + '\n' + str(tab_events) + '\nrequests:' + str(visits) + '\n' + str(page.evaluate('async () => await chrome.tabs.query({})')))
                data = page.evaluate("async () => (await chrome.storage.local.get('result')).result")
                self.assertEqual(data["query"], {"keyword": "AI", "city": "苏州", "limit": 2})
                self.assertEqual(data['request_id'],request_id)
                self.assertEqual(len(data["jobs"]), 2)
                self.assertEqual(len(data["companies"]), 1)
                self.assertEqual(data["jobs"][0]["salary"], "30-50K·15薪")
                self.assertEqual(data["companies"][0]["legal_name"], "测试科技有限公司")
                self.assertEqual(visits.count("/gongsi/company.html"), 1)
                self.assertNotIn("/job_detail/job3.html", visits)
                self.assertNotIn("securityId", str(data))
                self.assertEqual(errors, [])
                with page.expect_download() as pending:
                    page.locator('[data-export=json]').click()
                exported = pending.value.path().read_text(encoding='utf-8')
                self.assertIn('AI工程师1', exported)
                self.assertNotIn('securityId', exported)
                with page.expect_download() as pending:
                    page.locator('[data-export=jobs]').click()
                exported = pending.value.path().read_text(encoding='utf-8-sig')
                self.assertIn('岗位名称', exported)
                self.assertIn('30-50K·15薪', exported)
                # Expired/login-required state must stop without clicking login.
                needs_login = True
                page.locator('#start').click()
                page.locator('#status').filter(has_text='需要处理').wait_for(timeout=15000)
                self.assertIn('需要登录', page.locator('#detail').inner_text())
                self.assertFalse(any(path.startswith('/web/user/') for path in visits))
                stopped = page.evaluate("async () => (await chrome.storage.local.get('result')).result")
                self.assertEqual(stopped['status'],'needs_attention')
                self.assertEqual(stopped['jobs'],[])


if __name__ == "__main__":
    unittest.main()
