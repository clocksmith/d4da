import { mountBrand } from './d4da-brand.js?v=prism-20260919b';
import { mountAboutEffects } from './d4da-about.js?v=about-spa-20260919b';

export function mountAboutView() {
  const existing = document.getElementById('about-view');
  if (existing) return existing;
  const view = document.createElement('main');
  view.id = 'about-view';
  view.className = 'about-content about-view';
  view.hidden = true;
  view.innerHTML = `
    <header class="about-header">
      <a class="tree-root" data-d4da-brand href="/" aria-label="D4DA home">0xD4DA</a>
      <nav class="about-nav" aria-label="Site navigation">
        <a class="contact-link" href="/">Home</a>
        <a class="contact-link" href="/research/">Research</a>
        <a class="contact-link" href="/systems/">Systems</a>
        <a class="contact-link" href="/infra/">Infrastructure</a>
        <a class="contact-link" href="/about/" aria-current="page">About</a>
      </nav>
    </header>
    <section class="about-intro" aria-labelledby="about-title">
      <h1 id="about-title" tabindex="-1">Design for extensibility. Qualify for depth.</h1>
      <p>Our combined experience spans engineering leadership at Google, product engineering at Codecademy, startups, film, and marketing.</p>
      <blockquote class="about-quote">
        <p>“The price of reliability is the pursuit of the utmost simplicity.”</p>
        <footer>— C. A. R. Hoare, <cite><a href="https://noncombatant.org/hoare-emperors-old-clothes-turing-award/hoare-emperors-old-clothes.pdf" target="_blank" rel="noopener noreferrer">The Emperor’s Old Clothes</a></cite> (1981)</footer>
      </blockquote>
    </section>
    <section class="about-team" aria-label="Founders">
      <div class="about-people">
        <article class="about-person">
          <span class="about-portrait"><img src="/assets/team/hailey-robledo.jpg" alt="" width="88" height="88"></span>
          <div>
            <h2>Hailey</h2>
            <p class="about-role">Founder / Engineer</p>
            <p class="about-bio">Hailey is a full-stack engineer focused on React, A/B testing, and user engagement. Her work includes product engineering at Codecademy, with a background in film and marketing that informs how she builds interfaces and designs experiments.</p>
            <p class="about-superpower"><strong>Superpower:</strong> Verified <a href="https://www.unsw.edu.au/newsroom/news/2020/11/who-s-australia-s-best-super-recogniser--this-test-could-help-us" target="_blank" rel="noopener noreferrer">super-recognizer</a>, scoring in the <strong>99.9th percentile</strong> for face recognition in a university study.</p>
            <a class="about-email" href="mailto:hailey@d4da.com">hailey@d4da.com</a>
          </div>
        </article>
        <article class="about-person">
          <span class="about-portrait"><img src="/assets/team/anthony-robledo.jpg" alt="" width="88" height="88"></span>
          <div>
            <h2>Anthony</h2>
            <p class="about-role">Founder / Engineer</p>
            <p class="about-bio">Anthony's background spans engineering leadership at Google, design systems, developer tools, and graphics, including work on frameworks like Flutter and monitoring systems like Monarch. His current work includes GPU compilers, model inference, and browser agents.</p>
            <p class="about-superpower"><strong>Superpower:</strong> Can match any situation to a <a href="https://futurama.fandom.com/wiki/Brannigan,_Begin_Again/Quotes#:~:text=Zapp%20Brannigan%3A%20That%20was%20almost%20the%20perfect%20crime.%20But%20you%20forgot%20one%20thing%3A%20rock%20crushes%20scissors.%20But%20paper%20covers%20rock%C2%A0%E2%80%A6%20and%20scissors%20cuts%20paper!%20Kif%2C%20we%20have%20a%20conundrum.%0AKif%3A%20%5Bsigh%5D%0AZapp%20Brannigan%3A%20Search%20them%20for%20paper!%20And%20bring%20me%20a%20rock." target="_blank" rel="noopener noreferrer">Futurama quote, GIF, or video</a> in under 500 ms.</p>
            <a class="about-email" href="mailto:anthony@d4da.com">anthony@d4da.com</a>
          </div>
        </article>
      </div>
    </section>
  `;
  document.body.appendChild(view);
  mountBrand(view.querySelector('[data-d4da-brand]'));
  mountAboutEffects();
  return view;
}
