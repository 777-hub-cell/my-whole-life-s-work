import { defineConfig } from '@playwright/test'
import chromium from '@sparticuz/chromium'
export default defineConfig({
 testDir:'./e2e',timeout:30000,fullyParallel:false,workers:1,
 reporter:[['list'],['json',{outputFile:'/tmp/aharane-e2e-results.json'}]],
 outputDir:'/tmp/aharane-playwright',
 use:{baseURL:'http://127.0.0.1:8791',headless:true,launchOptions:{executablePath:process.env.CHROMIUM_PATH||await chromium.executablePath(),args:chromium.args.filter(arg=>arg!=='--single-process')},serviceWorkers:'allow',trace:'retain-on-failure'},
 projects:[{name:'phone',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}},{name:'desktop',use:{viewport:{width:1440,height:1000}}}],
 webServer:{command:'node dev/serve.mjs',url:'http://127.0.0.1:8791/aharane/healthz',timeout:30000,reuseExistingServer:false}
})
