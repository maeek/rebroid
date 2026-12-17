const {chromium}=require(process.cwd()+'/apps/web/node_modules/@playwright/test')
;(async()=>{
let browser=await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell'})
try{
const p=await browser.newPage({colorScheme:'dark'})
p.on('pageerror',e=>console.log(e.message.slice(0,120)))
for(const mode of ['gapps-running','gapps-failed','gapps-succeeded','custom-running']){
await p.goto('http://127.0.0.1:3189/skeleton-contract-test?editor=builder-'+mode,{timeout:90000})
await p.locator('pre[aria-label="Build logs"]').waitFor()
await p.evaluate(()=>document.fonts.ready)
for(let width of [1440,390,320,768,1024]){
await p.setViewportSize({width,height:width===1440?1100:844})
await p.locator('[data-builder-page]').evaluate((node,width)=>{node.style.width=width>=1024?'calc(100% - 288px)':'100%';node.style.marginLeft=width>=1024?'288px':'0'},width)
const measure=()=>p.evaluate(()=>{let x=document.querySelector('pre');return [document.documentElement.scrollWidth-innerWidth,x.clientHeight,x.scrollHeight,x.scrollWidth-x.clientWidth,document.documentElement.scrollHeight]})
let a=await measure()
if(width===1440||width===390)await p.screenshot({path:__dirname+'/'+mode+width+'.png',fullPage:true,animations:'disabled'})
const button=p.getByRole('button',{name:'Wrap',exact:true})
await button.evaluate(n=>n.click())
let b=await measure()
console.log(mode,width,a,b)
await button.evaluate(n=>n.click())
}
}
}finally{await browser.close()}
})()
