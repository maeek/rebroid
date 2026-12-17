const fs=require('fs'),req=require('module').createRequire(process.cwd()+'/apps/web/package.json'),icons=req('@tabler/icons-react'),react=req('react'),render=req('react-dom/server').renderToStaticMarkup
const base=f=>fs.readFileSync('apps/web/'+f).toString('base64')
const html=fs.readFileSync(__dirname+'/template.html','utf8').replace(/@([A-Z]\w+)/g,(_,n)=>render(react.createElement(icons['Icon'+n],{size:16,stroke:1.75})).replaceAll("'","&#39;")).replace('LOGO','data:image/png;base64,'+base('public/rebroid-icon-192.png')).replace('FONTS',['Regular','Medium','Bold'].map((f,i)=>'@font-face{font-family:Ubuntu;font-weight:'+ [400,500,700][i]+';src:url(data:font/ttf;base64,'+base('src/styles/fonts/Ubuntu-'+f+'.ttf')+')}').join(''))
fs.writeFileSync(__dirname+'/index.html',html)
;(async()=>{
let browser=await req('@playwright/test').chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell'})
try{
const p=await browser.newPage()
p.on('pageerror',console.error)
await p.goto('file://'+__dirname+'/index.html')
await p.evaluate(()=>document.fonts.ready)
for(let width of [1440,390,1024,1280]){
await p.setViewportSize({width,height:width===1440?900:800})
for(let i=0;i<3;i++){
await p.locator('header button').nth(i).click()
for(let state of ['Running','Failed','Complete']){
await p.selectOption('select',state)
let sizes=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.querySelector('pre')?.clientHeight])
if(state==="Running"){const stable=await p.evaluate(()=>{const pre=document.querySelector("pre"),h=document.documentElement.scrollHeight,w=document.documentElement.scrollWidth;pre.append(document.createTextNode("x".repeat(2000)+"\noutput".repeat(10000)));return h===document.documentElement.scrollHeight&&w===document.documentElement.scrollWidth&&pre.scrollHeight>pre.clientHeight});if(!stable)throw Error("overflow");await p.evaluate(()=>{document.querySelector("pre").lastChild.remove();follow=true;draw()})}
if(sizes[0]>width||state==='Running')console.log(width,i,state,sizes)
if(state==='Running'&&[1440,390].includes(width))await p.locator('.shell').screenshot({path:__dirname+'/'+ 'ABC'[i]+width+'.png'})
}
}
}
}finally{await browser.close()}
})()
