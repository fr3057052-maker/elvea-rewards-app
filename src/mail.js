// The welcome email. It goes out through Brevo's web API, because Render blocks normal mail ports on some plans.
import { config } from './config.js';

const safe = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const welcome = ({ name, email, code, percent, photo }) => {
  const page = `${config.storeUrl}/apps/rewards`, host = new URL(config.storeUrl).host;
  const hello = name ? `Assalam o alaikum ${name},` : 'Assalam o alaikum,';
  const subject = `Aap ka Elvea Rewards code: ${code}`;
  const text = [hello, '', 'Aap ke order ka shukriya. Aap ab Elvea Rewards ke member hain.', '', `Aap ka code: ${code}`,
    `Dost is code se ${percent}% extra off paate hain. Jab un ki payment confirm hoti hai to aap ko points milte hain, aur points se inaam.`, '',
    `Apni profile yahan kholein: ${page}`, `Log in ke liye yehi email likhein: ${email}. Password nahi chahiye, email par aik code aata hai.`, '', 'Elvéa Skincare', host].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#F3EDE3;font-family:Arial,Helvetica,sans-serif;color:#1E2A3A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td><img src="${safe(photo)}" alt="Aap ka Elvea Rewards card" width="560" style="display:block;width:100%;height:auto"></td></tr>
<tr><td style="padding:28px 28px 8px;font-size:17px;line-height:1.6">
<p style="margin:0 0 14px">${safe(hello)}</p>
<p style="margin:0 0 20px">Aap ke order ka shukriya. Aap ab <strong>Elvea Rewards</strong> ke member hain.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:#1E2A3A;border-radius:8px;padding:18px;color:#ffffff;font-size:15px">Aap ka code<br><span style="font-size:32px;line-height:1.4;font-weight:bold;color:#D7B96E;letter-spacing:1px">${safe(code)}</span></td></tr></table>
<p style="margin:20px 0">Dost is code se ${safe(percent)}% extra off paate hain. Jab un ki payment confirm hoti hai to aap ko points milte hain, aur points se inaam.</p>
<p style="margin:0 0 20px" align="center"><a href="${safe(page)}" style="display:inline-block;background:#1E2A3A;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:6px">Apni profile kholein</a></p>
<p style="margin:0 0 24px">Log in ke liye yehi email likhein: <strong>${safe(email)}</strong>. Password nahi chahiye, email par aik code aata hai.</p>
</td></tr>
<tr><td style="padding:16px 28px 24px;font-size:14px;border-top:1px solid #E5DDCF">Elvéa Skincare, <a href="${safe(config.storeUrl)}" style="color:#1E2A3A">${safe(host)}</a><br>Yeh email aap ke order ki wajah se aayi hai.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
};

export const makeMailer = (doFetch = fetch) => ({
  get ready() { return Boolean(config.mailKey); },
  from: config.mailFrom,
  // `setup` on the error means the account or key is the problem, not this one email.
  async send({ to, name, subject, html, text }) {
    if (!config.mailKey) throw Object.assign(new Error('BREVO_API_KEY abhi set nahi hai.'), { setup: true });
    const res = await doFetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.mailKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Elvéa Skincare', email: config.mailFrom }, to: [name ? { email: to, name } : { email: to }], subject, htmlContent: html, textContent: text }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return;
    const why = await res.json().catch(() => ({}));
    throw Object.assign(new Error(`Brevo (${res.status}): ${why.message || 'email nahi bheji'}`), { setup: [401, 402, 403, 429].includes(res.status) || /sender/i.test(why.message || '') });
  },
});
