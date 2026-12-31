"""Computed typography assertions for the actual Smart Scan UI, including portal."""
def assert_scan_typography(page, root, stage):
    result=page.locator(root).evaluate("""root=>{
      const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
      const control=[...root.querySelectorAll('button,select,input,textarea,summary')].filter(visible);
      const badControls=control.filter(e=>Math.abs(parseFloat(getComputedStyle(e).fontSize)-12)>.01).map(e=>({tag:e.tagName,size:getComputedStyle(e).fontSize,text:(e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,90)}));
      const elements=[root,...root.querySelectorAll('*')].filter(visible).filter(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
      const sizes={};
      const badText=elements.filter(e=>{const n=parseFloat(getComputedStyle(e).fontSize);sizes[n]=(sizes[n]||0)+1;return ![9,10,11,12,14,16].includes(n);}).map(e=>({tag:e.tagName,size:getComputedStyle(e).fontSize,text:e.textContent.trim().slice(0,90)}));
      const large=elements.filter(e=>parseFloat(getComputedStyle(e).fontSize)===16&&e.tagName!=='H1').map(e=>e.textContent.trim().slice(0,80));
      return {controls:control.length,sizes,badControls,badText,large,title:root.querySelector('h1')?getComputedStyle(root.querySelector('h1')).fontSize:null};
    }""")
    assert result['controls']>0,(stage,result)
    assert not result['badControls'] and not result['badText'] and not result['large'],(stage,result)
    if result['title'] is not None: assert result['title']=='16px',(stage,result)
    print(f"PASS typography {stage}: {result['controls']} controls, size histogram {result['sizes']}",flush=True)
