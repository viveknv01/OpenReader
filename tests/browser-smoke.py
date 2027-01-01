from playwright.sync_api import sync_playwright
from pathlib import Path
import time
import os
ROOT=Path(__file__).resolve().parent.parent
FIX=ROOT/"tests"/"fixtures"
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/"dist")))
Thread(target=server.serve_forever,daemon=True).start()
url=f"http://127.0.0.1:{server.server_port}/"
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process'])
 context=browser.new_context(viewport={'width':390,'height':844})
 page=context.new_page()
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.add_init_script("""window.SpeechSynthesisUtterance=class {constructor(text){this.text=text}};Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{voiceURI:'test-en',name:'Test English',lang:'en-IN',localService:true}],speak(u){window.testUtterance=u},cancel(){},addEventListener(){},removeEventListener(){}}})""")
 page.goto(url)
 page.wait_for_function("document.querySelector('#libraryStatus').textContent.includes('Web reader')")
 page.locator('#files').set_input_files(str(FIX/'sample.pdf'))
 page.locator('#reader').wait_for()
 page.wait_for_function("document.querySelector('#pdfCanvas').width > 300")
 assert page.locator('#pageLabel').inner_text()=='1 / 3'
 page.locator('#jump').click()
 page.locator('#pageInput').fill('2')
 page.locator('#jumpForm button').click()
 page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 3'")
 page.locator('#readerSettings').click()
 page.locator('#theme').select_option('dark')
 assert page.locator('html').get_attribute('data-theme')=='dark'
 page.locator('details summary').click()
 page.locator('#topMargin').fill('10')
 page.locator('#topMargin').dispatch_event('change')
 page.locator('#bottomMargin').fill('10')
 page.locator('#bottomMargin').dispatch_event('change')
 page.locator('#saveSettings').click()
 page.locator('#play').click()
 page.wait_for_function("window.testUtterance && window.testUtterance.text.includes('Example PDF page 2')")
 assert 'HEADER' not in page.evaluate('window.testUtterance.text')
 page.locator('#stop').click()
 page.locator('#back').click()
 page.locator('#files').set_input_files(str(FIX/'sample.epub'))
 page.locator('#reader').wait_for(timeout=10000)
 assert 'EPUB chapter 1' in page.locator('#textPage').inner_text()
 page.locator('#chapters').click()
 page.locator('#chapterList button').filter(has_text='Two').click()
 page.wait_for_function("document.querySelector('#textPage').textContent.includes('EPUB chapter 2')")
 page.locator('#back').click()
 page.locator('#files').set_input_files(str(FIX/'sample.txt'))
 page.locator('#reader').wait_for()
 assert 'Hello from OpenReader' in page.locator('#textPage').inner_text()
 page.wait_for_timeout(5200)
 assert page.locator('#readerControls').evaluate("e=>e.classList.contains('inactive')")
 page.locator('#reveal').click()
 page.locator('#back').click()
 page.wait_for_function("navigator.serviceWorker.controller !== null",timeout=30000)
 context.set_offline(True)
 page.reload()
 page.locator('#books .book').first.wait_for()
 assert page.locator('#books .book').count()==3
 page.get_by_role('button',name='PDF sample',exact=False).count()
 page.locator('.book-open').filter(has_text='PDF').click()
 page.locator('#reader').wait_for()
 assert page.locator('#pageLabel').inner_text()=='2 / 3'
 print('PASS: auto-hide/reveal, PDF import/render/jump, margin narration, mock TTS, EPUB TOC, TXT import, dark mode, offline reload and persisted page')
 print('Page errors:',errors)
 assert not errors
 browser.close()
