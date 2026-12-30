import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { AssistantBrowserWorkspace } from '../../src/renderer/src/pages/assistant/AssistantBrowserWorkspace'

const fixture = window as any
const noop = () => {}
const fallback = (_: unknown, key: PropertyKey) => String(key).startsWith('on') ? () => noop : async () => ({ success: false })
const api = {
    browserView: new Proxy({
        onDraftMove: (read: Function, receive: Function) => {
            fixture.readDraft = read
            fixture.receiveDraft = receive
            return () => { fixture.readDraft = fixture.receiveDraft = undefined }
        }
    }, { get: (target, key) => key in target ? Reflect.get(target, key) : String(key).startsWith('on') ? () => noop : async () => new Promise(()=>{}) }),
    agentControl: new Proxy({}, {get:fallback}),
    browserPopup: new Proxy({}, {get:fallback}),
    prepareNativeOverlay: undefined, setNativeOverlayVisible: undefined,
    getBrowserPreviewConfig: async () => ({ success: true, partition: 'fullscreen-test', webPreferences: '', profileScope: 'app', persistent: false, protectedMedia: { ready: true } }),
    getBrowserHistory: async () => ({ success: true, entries: [] }),
    getBrowserBookmarks: async () => ({ success: true, entries: [], bookmarks: [] })
}
fixture.devscope = new Proxy(api, { get: (target, key) => key in target ? target[key] : fallback(target,key) })
let chat=false
function Workspace() {
    const [request, setRequest] = useState<any>(null)
    const [active, setActive] = useState(true)
    fixture.activate = setActive
    return <div className="flex h-screen flex-col bg-sparkle-bg">
        <div className="flex h-9 shrink-0 items-center px-3 text-xs text-sparkle-text">Zyra Dev Light · Browser</div>
        <AssistantBrowserWorkspace workspaceKey="fullscreen" threadId="accessory:fullscreen" projectPath="C:/fixture"
            active={active} selectedTabId={null} controlState={null} navigationRequest={request} onNavigationRequestHandled={() => setRequest(null)}
            onWorkspaceStateChange={state => fixture.state=state} onLocalControlTargetChange={noop} surfaceRequest={null} onSurfaceRequestHandled={noop}
            onTabsChange={noop} onControllerChange={controller => { fixture.controller = controller }} onRequestTabSelection={noop}
            onDeveloperToast={noop} onOpenPreview={async () => {}} chatIntegration={chat} persistState={true} />
    </div>
}
const root=createRoot(document.getElementById('root')!)
const wait=()=>new Promise(resolve=>setTimeout(resolve,100))
const fields=()=>['Browser address','New tab search'].map(label=>document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!)
async function type(...values:string[]) {
    for(const [index,input] of fields().entries()) {
        if(!input) throw Error(JSON.stringify({chat,index,state:fixture.state,text:document.body.innerText.slice(0,120)}))
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,values[index])
        input.dispatchEvent(new Event('input',{bubbles:true}))
        input.blur()
        await wait()
    }
}
function check(...values:string[]) {
    const actual=fields().map(input=>input.value)
    if(JSON.stringify(actual)!==JSON.stringify(values)) throw Error(JSON.stringify({chat,actual,values}))
}
async function run(){
    for(chat of [false,true]) {
        root.render(<MemoryRouter key={String(chat)}><Workspace /></MemoryRouter>)
        await wait();await wait()
        const a=fixture.controller.createTab();await wait()
        await type('draft-a',' draft-one ')
        const b=fixture.controller.createTab('',{sessionMode:'incognito'});await wait()
        check('','')
        await type('draft-b','draft-two')
        fixture.controller.activateTab(a);await wait();check('draft-a',' draft-one ')
        fixture.controller.activateTab(b);await wait();check('draft-b','draft-two')
        if(JSON.stringify([fixture.state,localStorage]).includes('draft-')) throw Error('live draft persisted')
        fixture.controller.closeTab(b);await wait()
        fixture.controller.createTab('',{tabId:b});await wait();check('','')
        fixture.controller.activateTab(a);await wait()
        await type('', 'draft-blank')
        fixture.controller.activateTab(b);await wait()
        fixture.controller.activateTab(a);await wait();check('', 'draft-blank')
        await type('draft-escape','draft-escape')
        for(const input of fields()) input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
        await wait();check('','')
        await type('draft-transfer','  draft-transfer  ')
        const target = { tabId:a, threadId:'accessory:fullscreen', sessionMode:'normal' }
        if (fixture.readDraft({...target, threadId:'wrong'}) !== undefined || fixture.readDraft({...target,sessionMode:'incognito'}) !== undefined) throw Error('Wrong draft owner')
        const moved = fixture.readDraft(target)
        const snapshot=fixture.controller.closeTab(a,{transferred:true});await wait()
        if(JSON.stringify([snapshot,fixture.state,localStorage]).includes('draft-')) throw Error('draft persisted')
        fixture.receiveDraft(target, moved); await wait()
        fixture.controller.createTab('',{tabId:a});await wait();check('','')
        fixture.receiveDraft({...target,threadId:'wrong'},moved); await wait(); check('','')
        fixture.receiveDraft(target,moved); await wait(); check('draft-transfer','  draft-transfer  ')
        if (JSON.stringify([fixture.state,localStorage]).includes('draft-')) throw Error('moved text escaped the destination editor')
    }
}
run().then(()=>console.log('BROWSER_DRAFTS_PASS'),error=>console.error('BROWSER_DRAFTS_FAIL',error.stack))
