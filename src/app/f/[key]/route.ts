// Hosted enquiry page for the website and the Instagram / Facebook bio links.
// GET /f/<key>  (add ?embed=1 inside an iframe, ?project=<id> to preselect)
import { findFormByKey, formProjects } from '@/server/domains/integrations/forms/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

const CHANNEL_BADGE: Record<string, string> = {
  website: 'Website enquiry',
  instagram_bio: 'Instagram',
  facebook_bio: 'Facebook',
}

function html(body: string, title: string, status = 200, embed = false) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)} · Malhar Realty</title><meta name="robots" content="noindex">
<link rel="icon" href="/static/icons/favicon-32.png"><meta name="theme-color" content="#157a6b">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#17302b;background:linear-gradient(160deg,#0f5d52,#157a6b 45%,#1f9c88);min-height:100vh;display:flex;align-items:flex-start;justify-content:center;padding:28px 14px}
body.embed{background:transparent;padding:0}
.card{width:100%;max-width:440px;background:#fff;border-radius:22px;box-shadow:0 18px 50px rgba(0,0,0,.18);overflow:hidden}
body.embed .card{box-shadow:none;border:1px solid #e3ecea}
.top{padding:22px 22px 10px;text-align:center}.top img{height:54px;max-width:220px;object-fit:contain}
.badge{display:inline-block;margin-top:10px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#157a6b;background:#e6f4f1;border-radius:99px;padding:5px 10px}
h1{font-size:21px;margin:12px 0 4px}.sub{margin:0;color:#5d746f;font-size:13.5px}
form{padding:12px 22px 24px;display:grid;gap:13px}label{display:block;font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#5d746f;margin-bottom:6px}
input,select,textarea{width:100%;font:inherit;font-size:15px;padding:12px 13px;border:1.5px solid #d6e3e0;border-radius:12px;background:#fbfdfc;color:#17302b;outline:none}
input:focus,select:focus,textarea:focus{border-color:#157a6b;background:#fff;box-shadow:0 0 0 3px rgba(21,122,107,.12)}
textarea{min-height:76px;resize:vertical}.phone{display:flex;gap:8px}.phone span{display:grid;place-items:center;padding:0 12px;border:1.5px solid #d6e3e0;border-radius:12px;background:#f1f6f5;font-weight:700;color:#3d5853}
.chips{display:flex;flex-wrap:wrap;gap:7px}.chips button{font:inherit;font-size:13px;font-weight:600;padding:8px 13px;border-radius:99px;border:1.5px solid #d6e3e0;background:#fff;color:#3d5853;cursor:pointer}
.chips button.on{background:#157a6b;border-color:#157a6b;color:#fff}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.submit{margin-top:4px;font:inherit;font-size:16px;font-weight:700;color:#fff;background:linear-gradient(135deg,#157a6b,#1f9c88);border:0;border-radius:14px;padding:15px;cursor:pointer;box-shadow:0 8px 20px rgba(21,122,107,.3)}
.submit:disabled{opacity:.6}.err{display:none;background:#fdecef;color:#b3213c;border-radius:10px;padding:10px 12px;font-size:13.5px;font-weight:600}
.done{display:none;padding:34px 24px 40px;text-align:center}.done .i{width:64px;height:64px;border-radius:50%;margin:0 auto 14px;display:grid;place-items:center;background:#157a6b;color:#fff;font-size:30px}
.done h2{margin:0 0 6px}.done p{margin:0;color:#5d746f}.fine{font-size:11.5px;color:#8aa09b;text-align:center;margin:0}
</style></head><body${embed ? ' class="embed"' : ''}>${body}</body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } }
  )
}

export async function GET(req: Request, context: Ctx) {
  const { key } = await context.params
  const url = new URL(req.url)
  const embed = url.searchParams.get('embed') === '1'
  const found = await findFormByKey(key).catch(() => null)
  if (!found || !found.cfg.enabled) {
    return html(`<div class="card"><div class="top"><img src="/static/brand/logo-full.png" alt="Malhar Realty"><h1>Form unavailable</h1><p class="sub" style="padding-bottom:22px">This enquiry form is not active right now. Please contact Malhar Realty directly.</p></div></div>`, 'Form unavailable', 404)
  }
  const projects = await formProjects()
  const preset = Number(url.searchParams.get('project')) || found.cfg.project_id || null
  const options = projects.map((p) => `<option value="${p.id}" ${p.id === preset ? 'selected' : ''}>${esc(p.name)}${p.location ? ' — ' + esc(p.location) : ''}</option>`).join('')

  const body = `<div class="card">
  <div class="top">
    <img src="/static/brand/logo-full.png" alt="Malhar Realty">
    <div><span class="badge">${esc(CHANNEL_BADGE[found.channel] || 'Enquiry')}</span></div>
    <h1>${esc(found.cfg.title || 'Enquire now')}</h1>
    <p class="sub">Share your details and our property expert will call you.</p>
  </div>
  <form id="f" novalidate>
    <div class="err" id="err" role="alert"></div>
    <div><label for="name">Full name</label><input id="name" name="name" autocomplete="name" required maxlength="120" placeholder="Your name"></div>
    <div><label for="mobile">Mobile number</label><div class="phone"><span>+91</span><input id="mobile" name="mobile" type="tel" inputmode="numeric" autocomplete="tel-national" required maxlength="14" placeholder="10-digit mobile"></div></div>
    <div><label for="email">Email (optional)</label><input id="email" name="email" type="email" autocomplete="email" maxlength="160" placeholder="you@example.com"></div>
    ${projects.length ? `<div><label for="project">Project</label><select id="project" name="project_id"><option value="">Any project</option>${options}</select></div>` : ''}
    <div><label>Looking for</label><div class="chips" id="cfg">${['1 BHK', '2 BHK', '3 BHK', '4 BHK', 'Shop / Office'].map((x) => `<button type="button" data-v="${x}">${x}</button>`).join('')}</div></div>
    <div><label for="message">Message (optional)</label><textarea id="message" name="message" maxlength="1000" placeholder="Budget, preferred time to call…"></textarea></div>
    <div class="hp" aria-hidden="true"><label for="company_website">Leave empty</label><input id="company_website" name="company_website" tabindex="-1" autocomplete="off"></div>
    <button class="submit" id="go" type="submit">Get a call back</button>
    <p class="fine">By submitting you agree to be contacted by Malhar Realty about your enquiry.</p>
  </form>
  <div class="done" id="done"><div class="i">&#10003;</div><h2>Thank you!</h2><p>We have received your enquiry. Our team will call you shortly.</p></div>
</div>
<script>
(function(){
  var f=document.getElementById('f'),err=document.getElementById('err'),go=document.getElementById('go'),cfg='';
  document.getElementById('cfg').addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var on=b.classList.contains('on');[].forEach.call(this.children,function(x){x.classList.remove('on')});if(!on){b.classList.add('on');cfg=b.dataset.v}else cfg=''});
  function fail(m){err.textContent=m;err.style.display='block';go.disabled=false;go.textContent='Get a call back'}
  f.addEventListener('submit',function(e){
    e.preventDefault();err.style.display='none';
    var name=f.name.value.trim(),mob=f.mobile.value.replace(/\\D/g,'').slice(-10),email=f.email.value.trim();
    if(name.length<2)return fail('Please enter your name.');
    if(!/^[6-9]\\d{9}$/.test(mob))return fail('Please enter a valid 10-digit mobile number.');
    if(email&&!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return fail('Please enter a valid email address.');
    go.disabled=true;go.textContent='Sending…';
    var q=new URLSearchParams(location.search),body={name:name,mobile:mob,email:email,project_id:f.project_id?f.project_id.value:'',configuration:cfg,message:f.message.value.trim(),company_website:f.company_website.value,page_url:document.referrer||location.href};
    ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(function(k){if(q.get(k))body[k]=q.get(k)});
    fetch('/api/public/forms/${esc(key)}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      .then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
      .then(function(x){if(!x.ok)return fail(x.j.error||'Could not submit. Please try again.');f.style.display='none';document.getElementById('done').style.display='block'})
      .catch(function(){fail('Network error. Please check your connection and try again.')});
  });
})();
</script>`
  return html(body, found.cfg.title || 'Enquire now', 200, embed)
}
