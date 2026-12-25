// Label photos: sent sharper than meal photos, and retaking one keeps the other.
export async function part5({ tag, seed, click, text, ev, check, wait }) {
  await seed()
  // Remember each picture sent to the AI, and answer as the AI would.
  await ev(`(()=>{window.__sent=[];const f=window.fetch;window.fetch=async(u,o)=>{u=String(u);
    if(u.includes('/ai/read-front')||u.includes('/ai/read-label')){const body=JSON.parse(o.body);const b=new Blob([Uint8Array.from(atob(body.image.data),(c)=>c.charCodeAt(0))],{type:'image/jpeg'});const m=await createImageBitmap(b);window.__sent.push({path:u.includes('front')?'front':'label',w:m.width,h:m.height,chars:body.image.data.length});
      const out=u.includes('front')?{front:{name:'Oat Crunch '+window.__sent.length,brand:'Acme'}}:{label:{name:'Oat Crunch',servingGrams:40,calories:150+window.__sent.length,protein:5,carbs:27,fat:3}};return new Response(JSON.stringify(out),{status:200,headers:{'Content-Type':'application/json'}})}
    return f(u,o)}})()`)
  const attach = (name) => ev(`new Promise(async(done)=>{const c=document.createElement('canvas');c.width=3000;c.height=4000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,3000,4000);x.fillStyle='#000';x.font='40px sans-serif';for(let i=0;i<90;i++)x.fillText('Total fat 3 g small print line '+i,100,60+i*44);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',0.9));const d=new DataTransfer();d.items.add(new File([b],${JSON.stringify(name)},{type:'image/jpeg'}));const i=document.querySelector('input[aria-label="Photo"]');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}));done(true)})`)
  await click('Scan a nutrition label'); await wait(500)
  check(`${tag}: the backup offers the camera or the gallery`, !(await ev(`document.querySelector('input[aria-label="Photo"]').hasAttribute('capture')`)))
  await click('Take Product front photo'); await attach('front.jpg'); await wait(1500)
  await click('Take Nutrition Facts photo'); await attach('label.jpg'); await wait(1500)
  let sent = await ev(`window.__sent`)
  check(`${tag}: both label photos are sent`, sent.length === 2, sent)
  check(`${tag}: label photos are sent at about 2,000 px`, sent.every((s) => Math.max(s.w, s.h) === 2000), sent)
  check(`${tag}: and keep their shape`, sent.every((s) => s.w === 1500), sent)
  check(`${tag}: and stay under the AI's size limit`, sent.every((s) => s.chars < 4_500_000), sent)
  const name = await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith('Name'))?.querySelector('input').value`)
  check(`${tag}: the name came from the front photo`, name.startsWith('Oat Crunch'), name)
  await click('Retake Nutrition Facts photo'); await attach('label2.jpg'); await wait(1500)
  sent = await ev(`window.__sent`)
  check(`${tag}: retaking sends only that photo`, sent.length === 3 && sent[2].path === 'label', sent)
  const t = await text()
  check(`${tag}: the other photo stays`, (await ev(`document.querySelectorAll('img[alt$=" photo"]').length`)) === 2 && (await ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.trim().startsWith('Name'))?.querySelector('input').value`)) === name, t.slice(-300))
  await click('Close')
}
