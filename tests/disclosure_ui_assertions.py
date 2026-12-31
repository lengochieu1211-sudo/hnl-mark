"""Verify the shared disclosure on actual browser DOM, independently of state model."""
def assert_disclosure(trigger, expected_open):
    trigger.wait_for()
    trigger.scroll_into_view_if_needed()
    trigger.page.wait_for_timeout(190)
    state = trigger.evaluate("""(e)=>{const icon=e.querySelector(':scope > .hnl-disclosure-chevron');
      const style=getComputedStyle(icon),box=icon.getBoundingClientRect(),head=e.getBoundingClientRect();
      const isOpen=e.tagName==='SUMMARY'?e.parentElement.open:e.getAttribute('aria-expanded')==='true';
      return {open:isOpen,rotation:Math.round(new DOMMatrixReadOnly(style.transform).a),color:style.color,width:box.width,height:box.height,
        rightGap:head.right-box.right,headHeight:head.height,tag:e.tagName,marker:e.tagName==='SUMMARY'?getComputedStyle(e,'::marker').content:null,
        ariaHidden:icon.getAttribute('aria-hidden')};
    }""")
    assert state["open"]==expected_open,state
    assert state["rotation"]==(-1 if expected_open else 1),state
    assert state["color"]==("rgb(226, 183, 75)" if expected_open else "rgb(148, 163, 184)"),state
    assert state["width"]==16 and state["height"]==16 and state["headHeight"]>=44,state
    assert 0<=state["rightGap"]<=16 and state["ariaHidden"]=="true",state
    if state["tag"]=="SUMMARY": assert state["marker"] in ('""','none'),state

def toggle_disclosure(trigger):
    """Both keyboard open/close and the visible state must be correct."""
    assert_disclosure(trigger,False)
    trigger.focus()
    trigger.press("Space")
    assert_disclosure(trigger,True)
    trigger.press("Space")
    assert_disclosure(trigger,False)
