# Builds the public pages in docs/ (GitHub Pages). Run: python3 scripts/build-site.py docs
# Change EMAIL below to update the contact address on every page.
import os, sys
ROOT = sys.argv[1]
EMAIL = 'dinnerdecider.app@gmail.com'
UPDATED = '14 December 2026'
CSS = """
:root{--bg:#F3F5EF;--ink:#1B2620;--body:#2B3830;--muted:#56645B;--line:#DDE2D8;--green:#2F5D46;--surface:#fff}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--body);font:17px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 64px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin-bottom:28px}
header>a{white-space:nowrap}
header img{width:56px;height:56px;border-radius:13px}
header a{color:var(--ink);text-decoration:none;font-weight:700;font-size:20px}
nav{margin-left:auto;display:flex;gap:16px;font-size:15px}
@media (max-width:480px){nav{margin-left:0;width:100%}}nav a{color:var(--green)}
h1{color:var(--ink);font-size:32px;line-height:1.2;margin:0 0 8px}
h2{color:var(--ink);font-size:21px;margin:32px 0 8px}
.meta{color:var(--muted);font-size:15px;margin:0 0 24px}
a{color:var(--green)}
table{border-collapse:collapse;width:100%;font-size:15px;background:var(--surface);border-radius:12px;overflow:hidden}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--ink)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px 20px;margin:16px 0}
footer{margin-top:48px;color:var(--muted);font-size:14px}
@media (prefers-color-scheme:dark){:root{--bg:#121815;--ink:#E8EEE9;--body:#CFD8D2;--muted:#9AA79F;--line:#2E3A33;--green:#8CC7A6;--surface:#1C2420}}
"""
def page(path, title, body, depth=1):
    up = '../' * depth
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} - Dinner Decider</title><link rel="icon" href="{up}icon.svg"><style>{CSS}</style></head>
<body><main>
<header><img src="{up}icon.svg" alt=""><a href="{up}">Dinner Decider</a>
<nav><a href="{up}support/">Help</a><a href="{up}privacy/">Privacy</a><a href="{up}terms/">Terms</a></nav></header>
{body}
<footer>Dinner Decider is made by Teet Raudsep, Estonia. Contact: <a href="mailto:{EMAIL}">{EMAIL}</a></footer>
</main></body></html>
"""
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, 'w').write(html)

M = f'<a href="mailto:{EMAIL}">{EMAIL}</a>'

page('index.html', 'What’s for dinner?', f"""
<h1>What's for dinner? Snap your fridge. We'll decide.</h1>
<p class="meta">An iPhone app for busy parents.</p>
<p>Take a few photos of your fridge and pantry. Dinner Decider spots the ingredients and picks one dinner that fits your family: their allergies, tastes and the time you have tonight.</p>
<div class="card"><strong>Allergies are a hard rule.</strong> A suggested dinner never includes the allergies you set for your household and family members. Dinner ideas are made by AI, so always check labels too.</div>
<p><a href="support/">Help and contact</a> · <a href="privacy/">Privacy policy</a> · <a href="terms/">Terms of use</a></p>
""", depth=0)

page('privacy/index.html', 'Privacy policy', f"""
<h1>Privacy policy</h1>
<p class="meta">Last updated: {UPDATED}</p>
<p>Dinner Decider helps busy families decide what to cook tonight. This policy explains what information the app uses, why, who helps us process it, and how you can delete it. We do not sell your data, show ads, or track you across other apps or websites.</p>

<h2>1. Who we are</h2>
<p>Dinner Decider is made by Teet Raudsep, an individual developer in Estonia, who is the controller of your data. For anything about your data, email {M}.</p>

<h2>2. What we collect</h2>
<ul>
<li><strong>Account:</strong> your email address, or your Apple ID if you use Sign in with Apple (Apple may give us a private relay address instead of your real email).</li>
<li><strong>Household settings:</strong> household size, foods to avoid, allergies, weeknight cooking time, spice level, favourite cuisines, units and how adventurous you like dinners.</li>
<li><strong>Family members you add:</strong> first name, age, likes, dislikes and allergies. You choose what to enter; a nickname is fine.</li>
<li><strong>Fridge and pantry photos</strong> you take or choose, and the ingredients you confirm or type.</li>
<li><strong>Your dinners:</strong> dinners you cooked, ratings, notes, favourites, weekly plans and, if you add one, a photo of your dinner.</li>
<li><strong>Usage counts and subscription:</strong> when your free trial started, how many dinners you asked for, and whether you have Premium.</li>
</ul>
<p>We do not collect your location, contacts, or advertising identifiers.</p>

<h2>3. How we use it</h2>
<ul>
<li>To find the food in your photos and suggest dinners that fit your household.</li>
<li>To keep your settings, past dinners and plans so you see them on any device you sign in on.</li>
<li>To apply the free trial, the free weekly dinner and Premium.</li>
<li>To keep the service safe and fix problems (for example, error logs).</li>
</ul>
<p>We use your data to provide the service you asked for (performance of a contract). Allergy information counts as health information: we use it only to keep allergens out of your dinner suggestions, and only after you agree in the app (your explicit consent).</p>

<h2>4. AI processing (Claude by Anthropic)</h2>
<p>Before the first photo or ingredient list is sent, the app asks for your permission. After you agree, our server sends your photos, ingredients, household settings and family member details to Claude, an AI service from Anthropic, PBC, to read the photos and suggest dinners. Anthropic processes this data on our behalf under its commercial terms. It does not use it to train its AI models and keeps it only for a limited time, as set out in those terms.</p>
<p>Dinner suggestions are made by AI and can contain mistakes. Always check ingredient labels for allergens yourself.</p>

<h2>5. Who else processes your data</h2>
<table>
<tr><th>Service</th><th>What for</th><th>What it receives</th></tr>
<tr><td>Supabase</td><td>Hosting: sign-in, database, photo storage, server functions</td><td>Everything in section 2</td></tr>
<tr><td>Anthropic (Claude)</td><td>Reading photos and suggesting dinners</td><td>Photos, ingredients, household and family details</td></tr>
<tr><td>RevenueCat</td><td>Managing Premium subscriptions</td><td>Your account ID and your purchase history from Apple</td></tr>
<tr><td>Apple</td><td>Sign in with Apple, app delivery and payments</td><td>Your Apple sign-in and purchases</td></tr>
<tr><td>Unsplash</td><td>Example photos of dishes</td><td>The dish name; your phone loads the photo from Unsplash, which sees your IP address</td></tr>
</table>

<h2>6. Where your data is stored</h2>
<p>Supabase stores your data on Amazon Web Services servers. Anthropic, RevenueCat and Unsplash are based in the United States. Transfers outside the EU are covered by the providers' data processing terms, including the EU Standard Contractual Clauses.</p>

<h2>7. How long we keep it</h2>
<ul>
<li><strong>Fridge and pantry photos:</strong> deleted from our server as soon as the food in them has been read.</li>
<li><strong>Everything else:</strong> kept until you delete it or delete your account.</li>
<li><strong>When you delete your account:</strong> your account, settings, family members, dinners, plans and photos are deleted straight away. Backups held by our hosting provider are overwritten within 30 days.</li>
</ul>

<h2>8. Deleting your account</h2>
<p>In the app: Profile, then Delete account. This deletes your account and everything listed above. You can also email {M} and we will do it for you. Deleting the account does not cancel a Premium subscription: cancel it in your App Store account settings.</p>

<h2>9. Children</h2>
<p>Dinner Decider is meant for adults planning family meals. It is not for children to use. Parents may add details about their children (a first name, age, likes and allergies) to get suitable dinners; please add only what is needed.</p>

<h2>10. Your rights</h2>
<p>If you are in the EU or UK, you can ask to see, correct, download or delete your data, and you can withdraw your consent to AI processing at any time by deleting your account. To do any of this, email {M}. You can also complain to your data protection authority; in Estonia that is the Andmekaitse Inspektsioon (Data Protection Inspectorate).</p>

<h2>11. Changes</h2>
<p>If we change this policy, we will update the date at the top, and tell you in the app if the change is important.</p>
""")

page('terms/index.html', 'Terms of use', f"""
<h1>Terms of use</h1>
<p class="meta">Last updated: {UPDATED}</p>
<p>These terms apply when you use the Dinner Decider app, made by Teet Raudsep, Estonia. Apple's <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Standard Licensed Application End User License Agreement</a> also applies. If the two differ, these terms add to Apple's agreement for the points below.</p>

<h2>1. What the app does</h2>
<p>Dinner Decider uses AI to read photos of your food and suggest dinners. Suggestions are ideas, not professional dietary, medical or food-safety advice.</p>

<h2>2. Allergies and food safety</h2>
<p>The app is built to leave out the allergies you set, but AI can make mistakes and ingredient labels can change. Always check ingredients and labels yourself before cooking, especially for serious allergies. Cook food safely and to the right temperature.</p>

<h2>3. Your account</h2>
<p>Keep your sign-in details safe. You can delete your account at any time in Profile. See the <a href="../privacy/">privacy policy</a> for how your data is handled.</p>

<h2>4. Free use and Premium</h2>
<p>New users get a 14-day free trial with everything included except the weekly planner. After that, the free plan includes one dinner a week. Premium is a monthly or yearly auto-renewing subscription with unlimited dinners, the weekly planner, three ideas to choose from and favourites.</p>
<p>Payment is charged to your Apple Account when you confirm the purchase. The subscription renews automatically unless you turn it off at least 24 hours before the end of the current period. You can manage or cancel it in your App Store account settings. Refunds are handled by Apple.</p>
<p>To keep the service fair for everyone, each account can ask for a limited number of dinners per day.</p>

<h2>5. Acceptable use</h2>
<p>Don't misuse the app, for example by trying to get around the limits, uploading photos you have no right to use, or overloading the service.</p>

<h2>6. Changes and availability</h2>
<p>We may improve or change the app and these terms. If a change is important, we will tell you in the app. The service may sometimes be unavailable, for example during maintenance.</p>

<h2>7. Contact</h2>
<p>Questions: {M}.</p>
""")

page('support/index.html', 'Help', f"""
<h1>Help and contact</h1>
<p>Email {M}. We usually answer within two working days.</p>

<h2>Common questions</h2>
<div class="card"><strong>How does it work?</strong><br>Tap "What's for dinner?", take a few photos of your fridge and cupboards (or type what you have), check the ingredient list, and the app picks one dinner.</div>
<div class="card"><strong>How do I set up allergies?</strong><br>Open Profile for your household settings, and Family to add each person with their own allergies. Allergies are always kept out of suggestions. Always check labels too.</div>
<div class="card"><strong>How do I cancel Premium?</strong><br>On your iPhone: Settings → your name → Subscriptions → Dinner Decider → Cancel Subscription. In the app, the Premium screen also has Manage subscription.</div>
<div class="card"><strong>I bought Premium but don't see it.</strong><br>Open the Premium screen and tap Restore purchases. Make sure you're signed in to the same account you bought it on.</div>
<div class="card"><strong>How do I delete my account?</strong><br>In the app: Profile → Delete account. This deletes your data and photos. It doesn't cancel a subscription, so cancel that in Settings first.</div>
<div class="card"><strong>Why did I get "no more dinners"?</strong><br>The free plan includes one dinner a week after the 14-day trial. Premium gives unlimited dinners.</div>
""")
