const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const code=fs.readFileSync(__dirname+'/index.html','utf8').split('<script>')[1].split('</script>')[0]
const key='shop-ledger-demo:v6'
function fixture(){
 let data=null,full=false
 const storage={getItem:k=>k===key?data:null,setItem(k,v){if(full)throw Error('quota');data=v}}
 function tab(){
  const dom={},events={}
  const ctx=vm.createContext({window:{addEventListener:(name,f)=>events[name]=f,scrollTo(){}},document:{querySelector:q=>dom[q]??={querySelectorAll:()=>[]}},history:{pushState(){},back(){}},localStorage:storage,confirm:()=>true,setTimeout(){},clearTimeout(){},events})
  vm.runInContext(code,ctx)
  const run=src=>vm.runInContext(src,ctx)
  return {run,click:(act,id='')=>run('tap('+JSON.stringify(act)+','+JSON.stringify(id)+')'),sync:()=>events.storage({key}),read:()=>JSON.parse(run('JSON.stringify(shop)')),form:x=>run('Object.assign(form,'+JSON.stringify(x)+')'),html:()=>dom.main.innerHTML,restore:async text=>dom['#restore'].onchange({target:{files:[{size:text.length,text:async()=>text}]}})}
 }
 return {tab,get data(){return data},set data(v){data=v},set full(v){full=v}}
}
const tests=[]
function test(name,fn){tests.push([name,fn])}
function buy(t,...ids){for(const p of ids)t.click('plus',p);for(const a of ['checkout','pay','paid'])t.click(a)}
function change(t,id,patch){t.click('admin');t.click('edit',id);t.form(patch);t.click('save')}
test('切店不改变另一标签的当前门店',f=>{
 const a=f.tab(),b=f.tab();a.click('pick','102');b.sync();assert.equal(b.read().id,'101')
 b.click('plus','p0');a.sync();assert.equal(a.read().id,'102');assert.deepEqual(a.read().cart,{})
})
test('损坏数据通知后拒绝覆盖',f=>{
 const a=f.tab();a.click('plus','p0');f.data='{broken';a.sync();assert.throws(()=>a.click('plus','p1'));assert.equal(f.data,'{broken')
})
test('确认页遇到改价必须重新核价',f=>{
 const a=f.tab();a.click('plus','p0');a.click('checkout');a.click('pay');change(f.tab(),'p0',{price:'51.25'});a.sync()
 assert.equal(a.run('screen'),'shop');assert.match(a.html(),/51.25/);assert.throws(()=>a.click('paid'));assert.equal(a.read().entries.length,0)
})
test('暂停接单后结算自动退出',f=>{
 const a=f.tab();a.click('plus','p0');a.click('checkout');f.tab().click('business');a.sync();assert.equal(a.run('screen'),'shop');assert.throws(()=>a.click('checkout'))
})
test('保存失败时订单和库存一起回滚，再试仅成交一次',f=>{
 const a=f.tab();a.click('plus','p0');a.click('checkout');a.click('pay');const before=f.data;f.full=true;assert.throws(()=>a.click('paid'));assert.equal(f.data,before);assert.equal(a.read().items[0].stock,12)
 f.full=false;a.click('paid');assert.equal(f.tab().read().items[0].stock,11)
})
test('备份缺少成交记录应拒绝',async f=>{
 const a=f.tab();buy(a,'p0');const before=f.data,d=JSON.parse(before);d.list[0].entries=[];await a.restore(JSON.stringify(d));assert.equal(f.data,before)
})
test('备份收款金额和明细不符应拒绝',async f=>{
 const a=f.tab();buy(a,'p0');const before=f.data,d=JSON.parse(before);d.list[0].orders[0].total='0.01';await a.restore(JSON.stringify(d));assert.equal(f.data,before)
})
test('缺少退款明细的新版账本应拒绝',async f=>{
 const a=f.tab();buy(a,'p0');a.click('cancelOrder',a.read().entries[0].id);const before=f.data,d=JSON.parse(before);delete d.list[0].entries[0].refunds;await a.restore(JSON.stringify(d));assert.equal(f.data,before)
})
test('部分退款后原商品仍可搜到',f=>{
 const a=f.tab();buy(a,'p0','p1');a.click('stats');a.click('refund',a.read().entries[0].id);a.click('part','p0');a.form({count:'1'});a.click('reverse');a.run("query='海盐拿铁';render()");assert.match(a.html(),/模拟退款/)
})
test('接单后再撤单必须失败',f=>{
 const a=f.tab();buy(a,'p0');const id=a.read().entries[0].id;a.click('advance',id);assert.throws(()=>a.click('cancelOrder',id));assert.equal(a.read().items[0].stock,11)
})
test('库存缩减与下架同步修正购物车',f=>{
 const a=f.tab();a.click('plus','p1');a.click('plus','p1');change(a,'p1',{stock:'1'});assert.equal(a.read().cart.p1,1);a.click('toggle','p1');assert.deepEqual(a.read().cart,{})
})
test('成本缺失商品退清后恢复利润计算',f=>{
 const a=f.tab();change(a,'p1',{unit:''});buy(a,'p1','p0');a.click('stats');assert.match(a.html(),/成本不全/);a.click('refund',a.read().entries[0].id);a.click('part','p1');a.form({count:'1'});a.click('reverse');assert.match(a.html(),/14.30/)
})
test('满库存退款不得溢出或重复冲销',f=>{
 const a=f.tab();buy(a,'p0');change(a,'p0',{stock:'99999999'});a.click('stats');a.click('refund',a.read().entries[0].id);const before=f.data;assert.throws(()=>a.click('reverse'));assert.equal(f.data,before);a.click('loss','1');a.click('reverse');assert.equal(f.tab().read().entries[0].damaged,1170)
})
test('连续退款后备份可恢复并继续经营',async f=>{
 const a=f.tab();buy(a,'p0','p1','p1');const id=a.read().entries[0].id
 for(const loss of ['0','1']){a.click('stats');a.click('refund',id);a.click('part','p1');a.form({count:'1'});a.click('loss',loss);a.click('reverse')}
 const backup=f.data;a.click('plus','p0');await a.restore(backup);assert.deepEqual(f.tab().read().cart,{});assert.equal(a.read().entries[0].returned,3200);a.click('stats');a.click('refund',id);a.click('reverse');assert.equal(f.tab().read().entries[0].damaged,720)
})
test('99 件限量与分币精度',f=>{
 const a=f.tab();change(a,'p0',{stock:'',unit:'0',price:'0.01'});for(let i=0;i<99;i++)a.click('plus','p0');assert.throws(()=>a.click('plus','p0'));buy(a);assert.equal(f.tab().read().entries[0].gross,99)
})
test('其他门店成交不打断本店结算',f=>{
 const a=f.tab();a.click('plus','p0');a.click('checkout');a.click('pay')
 const b=f.tab();b.click('pick','102');buy(b,'p0');a.sync();assert.equal(a.run('screen'),'confirm')
 a.click('paid');a.click('shop');assert.equal(a.read().entries[0].gross,2600);b.sync();assert.equal(b.read().entries[0].gross,2990)
})
test('另一页加购不清空商品编辑草稿',f=>{
 const a=f.tab(),b=f.tab();a.click('edit','p2');a.form({price:'8.80'});b.click('plus','p0');a.sync()
 assert.equal(a.run('screen'),'edit');a.click('save');assert.equal(a.read().items[2].cents,880);assert.equal(a.read().cart.p0,1)
})
test('旧版超过 20 笔成交仍可恢复',async f=>{
 const a=f.tab();for(let i=0;i<21;i++){buy(a,'p0');a.click('cancelOrder',a.read().orders[0].id)}
 const d=JSON.parse(f.data);d.list[0].orders.pop();for(const e of d.list[0].entries)delete e.receiptRequired
 f.data=JSON.stringify(d);assert.equal(f.tab().read().entries.length,21)
})
test('同一订单多次报损和退货按成交价入账',f=>{
 const a=f.tab();buy(a,'p0','p0','p0');change(a,'p0',{price:'0.01',unit:'0.00'})
 for(const loss of ['1','0','1']){a.click('stats');a.click('refund',a.read().entries[0].id);a.click('part','p0');a.form({count:'1'});a.click('loss',loss);a.click('reverse')}
 const s=f.tab().read();assert.equal(s.entries[0].returned,7800);assert.equal(s.entries[0].damaged,2340);assert.equal(s.items[0].stock,10)
})
test('非预期支付状态不可纳入账本',async f=>{
 const a=f.tab();buy(a,'p2');const before=f.data,d=JSON.parse(before);d.list[0].orders[0].result='已取消支付';await a.restore(JSON.stringify(d));assert.equal(f.data,before)
})
test('改写后导入失败保留原始数据',async f=>{
 const a=f.tab();a.click('plus','p1');const saved=f.data;a.click('plus','p1');f.full=true;await a.restore(saved);assert.equal(a.read().cart.p1,2);assert.equal(f.tab().read().cart.p1,2)
})
test('24 组不同价格、成本和退货顺序逐笔对账',f=>{
 for(let i=1;i<=24;i++){
  const t=fixture(),a=t.tab(),price=1+i*317,cost=i*91,qty=1+i%6
  change(a,'p0',{price:(price/100).toFixed(2),unit:(cost/100).toFixed(2)})
  buy(a,...Array(qty).fill('p0'));let loss=0
  for(let j=1;j<=qty;j++){
   const damaged=(i+j)%3===0;loss+=Number(damaged)
   a.click('stats');a.click('refund',a.read().entries[0].id);a.click('part','p0');a.form({count:'1'});a.click('loss',damaged?'1':'0');a.click('reverse')
   const s=t.tab().read();assert.equal(s.items[0].stock,12-qty+j-loss);assert.equal(s.entries[0].returned,j*price)
   const net=((price-cost)*(qty-j)-cost*loss)/100
   assert(a.html().includes('class="headline">'+net.toFixed(2)+'</div>'))
  }
 }
})
;(async()=>{for(const [name,fn] of tests)try{await fn(fixture());console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message.split('\n')[0]);process.exitCode=1}})()
