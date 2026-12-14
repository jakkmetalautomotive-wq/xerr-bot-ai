export const metadata = { title: 'Jakk Chatbot | XERR Autoteam' }

export default function Home() {
  return <main lang="en">
    <style>{`
      body{margin:0;background:#091625;color:#f4f8fc}
      main{max-width:940px;margin:auto;font:17px/1.55 Arial,sans-serif}
      header,footer,nav{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
      header{padding:12px 0 24px;border-bottom:1px solid #355067;font-size:20px}
      img{border-radius:14px}
      section{padding:clamp(36px,7vw,84px) 0}
      h1{font-size:clamp(40px,6vw,72px);line-height:1.05;letter-spacing:-.045em;margin:14px 0 22px;max-width:750px}
      p{max-width:640px;color:#c2d4e5}
      small,a{color:#84e7d3}
      nav{margin-top:30px}
      nav a:first-child{background:#84e7d3;color:#091625;padding:13px 20px;font-weight:bold;border-radius:10px;text-decoration:none}
      article{padding:18px 24px;background:#142a40;border-radius:16px}
      h2{font-size:21px;margin:0}
      ol{padding-left:22px;color:#d7e3ee}
      li{margin-top:8px}
      footer{padding:26px 0;font-size:15px}
    `}</style>
    <header><img src="/xerr-icon.png" alt="XERR" width="54" height="54"/>Jakk Chatbot</header>
    <section><small>XERR AUTOTEAM · FACEBOOK MESSENGER</small>
    <h1>Find a frame for your car in Messenger.</h1>
    <p>Ask about sizes, see installation guides or build an order with XERR Autoteam. Our assistant replies in Thai. Type <strong lang="th">คุยกับแอดมิน</strong> to reach the shop team.</p>
    <nav><a href="https://www.facebook.com/messages/t/467028736654467/">Open Messenger ↗</a><a href="/review">Reviewer sign-in →</a></nav></section>
    <article><h2>How ordering works</h2><ol>
    <li>Send <strong lang="th">สั่งซื้อ</strong> (order) to the XERR Autoteam Page.</li>
    <li>Choose a frame and select the finish, size and available options on the cards.</li>
    <li>Check the order total and shipping options before making a payment.</li></ol></article>
    <footer><a href="/privacy">Privacy policy</a><a href="/data-deletion">Request data deletion</a></footer>
  </main>
}
