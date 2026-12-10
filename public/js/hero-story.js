// Animated hero illustration (inline SVG; styles live in app.css under .story-fig).
// Illustration only: it does not show real bakeries, quotes or orders.
export const heroStory = `<figure class="story-fig">
<svg class="story" viewBox="0 0 400 400" role="img" aria-label="Illustration in four steps: a customer's cake request arrives and the baker sends a quote, the cake bakes in the oven, a scooter delivers it, and guests cheer at the party.">
  <defs>
    

    <!-- Reusable baker (front view) -->
    <g id="baker">
      <path d="M118 296 Q120 214 175 208 Q230 214 232 296 Z" fill="#F3F3F0"/>
      <path d="M134 296 Q136 232 175 228 Q214 232 216 296 Z" fill="#B5214F"/>
      <rect x="160" y="248" width="30" height="22" rx="6" fill="#8F1A3E"/>
      <circle cx="175" cy="168" r="46" fill="#F6CDA8"/>
      <g fill="#FFFFFF" stroke="#E6E0E4" stroke-width="2">
        <rect x="140" y="112" width="70" height="22" rx="6"/>
        <circle cx="146" cy="100" r="20"/><circle cx="175" cy="88" r="24"/><circle cx="204" cy="100" r="20"/>
      </g>
      <path d="M132 150q6-14 22-14" stroke="#7A4A2A" stroke-width="8" stroke-linecap="round" fill="none"/>
      <path d="M218 150q-6-14 -22-14" stroke="#7A4A2A" stroke-width="8" stroke-linecap="round" fill="none"/>
      <g class="blink"><ellipse cx="156" cy="170" rx="7" ry="9" fill="#2A1A24"/><ellipse cx="194" cy="170" rx="7" ry="9" fill="#2A1A24"/>
        <circle cx="158.5" cy="166" r="2.6" fill="#fff"/><circle cx="196.5" cy="166" r="2.6" fill="#fff"/></g>
      <ellipse cx="140" cy="186" rx="9" ry="6" fill="#F59BB0" opacity=".75"/><ellipse cx="210" cy="186" rx="9" ry="6" fill="#F59BB0" opacity=".75"/>
      <path d="M164 188q11 12 22 0" stroke="#8F1A3E" stroke-width="4" stroke-linecap="round" fill="none"/>
      <path d="M128 244q-18 30 6 44" stroke="#F6CDA8" stroke-width="14" stroke-linecap="round" fill="none"/>
    </g>
  </defs>

  <!-- ============ SCENE 1: request + quote ============ -->
  <g class="scene s1">
    <rect width="400" height="400" fill="#E4EEDB"/>
    <rect x="38" y="70" width="92" height="86" rx="12" fill="#F4FAEE" stroke="#CFE0C2" stroke-width="4"/>
    <path d="M84 70v86M38 113h92" stroke="#CFE0C2" stroke-width="4"/>
    <rect y="290" width="400" height="110" fill="#F6E7B0"/><rect y="290" width="400" height="10" fill="#E9D48A"/>
    <!-- counter items -->
    <ellipse cx="58" cy="284" rx="40" ry="22" fill="#C98B4E"/><path d="M36 272l10-2M54 266l10-1M72 270l9 2" stroke="#F1D2A0" stroke-width="4" stroke-linecap="round"/>
    <circle cx="112" cy="282" r="15" fill="#D9A15F"/><circle cx="106" cy="278" r="2.5" fill="#6B4226"/><circle cx="118" cy="284" r="2.5" fill="#6B4226"/>
    <rect x="30" y="302" width="34" height="22" rx="4" fill="#5A3A2A"/><rect x="68" y="306" width="34" height="22" rx="4" fill="#5A3A2A"/>
    <g class="hop1">
      <use href="#baker"/>
      <g class="tap"><path d="M222 244q20 10 30-4" stroke="#F6CDA8" stroke-width="14" stroke-linecap="round" fill="none"/></g>
    </g>
    <!-- phone -->
    <g class="phone">
      <rect x="262" y="150" width="62" height="104" rx="12" fill="#2A1A24"/>
      <rect x="267" y="158" width="52" height="88" rx="8" fill="#FFFFFF"/>
      <rect x="274" y="166" width="38" height="28" rx="5" fill="#F8E3EA"/>
      <rect x="282" y="176" width="22" height="14" rx="3" fill="#B5214F"/><rect x="286" y="170" width="14" height="10" rx="3" fill="#FFF"/>
      <rect x="274" y="202" width="38" height="6" rx="3" fill="#E6E0E4"/><rect x="274" y="214" width="26" height="6" rx="3" fill="#E6E0E4"/>
      <rect x="274" y="228" width="38" height="12" rx="6" fill="#3F6B49"/>
      <circle class="ring" cx="293" cy="150" r="18" fill="none" stroke="#B5214F" stroke-width="3"/>
    </g>
    <g class="tag"><path d="M288 118h44a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8h-44l-12-16z" fill="#B5214F"/><circle cx="284" cy="134" r="3" fill="#FBFBF8"/>
      <rect x="298" y="130" width="24" height="4" rx="2" fill="#fff"/><rect x="298" y="138" width="16" height="4" rx="2" fill="#fff" opacity=".8"/></g>
    <path class="heart" d="M360 112c-8-12-24-2-14 10l14 12 14-12c10-12-6-22-14-10z" fill="#F06C8D"/>
  </g>

  <!-- ============ SCENE 2: oven ============ -->
  <g class="scene s2">
    <rect width="400" height="400" fill="#E4EEDB"/>
    <circle cx="200" cy="92" r="30" fill="#fff" stroke="#CFE0C2" stroke-width="5"/>
    <path d="M200 68v5M200 111v5M176 92h5M219 92h5" stroke="#6F5D69" stroke-width="3" stroke-linecap="round"/>
    <line class="hand" x1="200" y1="92" x2="200" y2="74" stroke="#B5214F" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="200" cy="92" r="3.5" fill="#2A1A24"/>
    <rect y="300" width="400" height="100" fill="#F6E7B0"/><rect y="300" width="400" height="10" fill="#E9D48A"/>
    <!-- oven -->
    <rect x="236" y="150" width="148" height="160" rx="16" fill="#8E8A93"/>
    <rect x="236" y="150" width="148" height="34" rx="16" fill="#A9A5AE"/>
    <circle cx="262" cy="167" r="7" fill="#F3F3F0"/><circle cx="292" cy="167" r="7" fill="#F3F3F0"/><circle cx="322" cy="167" r="7" fill="#F3F3F0"/>
    <rect x="352" y="161" width="20" height="12" rx="4" fill="#3F6B49"/>
    <rect x="248" y="192" width="124" height="104" rx="12" fill="#5B5760"/>
    <rect x="258" y="202" width="104" height="72" rx="8" fill="#2A1A24"/>
    <rect class="glow" x="258" y="202" width="104" height="72" rx="8" fill="#FF9A3C"/>
    <rect x="262" y="281" width="96" height="7" rx="3.5" fill="#D9D6DC"/>
    <g class="tin">
      <rect x="290" y="257" width="60" height="14" rx="3" fill="#D9D6DC"/>
      <ellipse class="batter" cx="320" cy="257" rx="28" ry="26" fill="#E3AD6C"/>
      <path d="M296 246q24-8 48 0" stroke="#F1D2A0" stroke-width="3" stroke-linecap="round" fill="none"/>
    </g>
    <rect x="258" y="202" width="104" height="72" rx="8" fill="none" stroke="#2A1A24" stroke-width="3"/>
    <circle class="steam" cx="270" cy="140" r="7" fill="#fff"/><circle class="steam b" cx="310" cy="136" r="9" fill="#fff"/><circle class="steam c" cx="350" cy="140" r="7" fill="#fff"/>
    <!-- baker in oven mitts -->
    <g transform="translate(-52 0)"><g class="hop2"><use href="#baker"/>
      <path d="M222 244q22 6 36 14" stroke="#F6CDA8" stroke-width="14" stroke-linecap="round" fill="none"/>
      <circle cx="262" cy="262" r="12" fill="#B5214F"/></g></g>
    <g class="ding"><path d="M30 130l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#F6C94A"/>
      <path d="M62 84l4 9 9 4-9 4-4 9-4-9-9-4 9-4z" fill="#F6C94A"/><path d="M92 62l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" fill="#F6C94A"/></g>
  </g>

  <!-- ============ SCENE 3: delivery ============ -->
  <g class="scene s3">
    <rect width="400" height="400" fill="#DDEFF5"/>
    <circle cx="330" cy="92" r="28" fill="#F6E7B0"/>
    <g class="cloud"><ellipse cx="90" cy="100" rx="38" ry="14" fill="#fff"/><ellipse cx="110" cy="90" rx="24" ry="14" fill="#fff"/>
      <ellipse cx="260" cy="140" rx="34" ry="12" fill="#fff"/><ellipse cx="278" cy="131" rx="20" ry="12" fill="#fff"/></g>
    <path d="M0 260q70-70 150-20t140-30 110 30v160H0z" fill="#CFE0C2"/>
    <path d="M0 290q90-50 180-10t220-20v130H0z" fill="#B5D3A8"/>
    <!-- houses -->
    <g><rect x="40" y="250" width="50" height="40" fill="#F8E3EA"/><path d="M34 252l31-24 31 24z" fill="#B5214F"/><rect x="58" y="266" width="14" height="24" fill="#8F1A3E"/></g>
    <g><rect x="290" y="244" width="60" height="46" fill="#FFF1D6"/><path d="M284 246l36-28 36 28z" fill="#8F1A3E"/><rect x="312" y="264" width="16" height="26" fill="#B5214F"/></g>
    <rect y="300" width="400" height="100" fill="#6F6A73"/>
    <rect y="296" width="400" height="8" fill="#A9A5AE"/>
    <g class="dashes"><g fill="#F6E7B0"><rect x="0" y="346" width="26" height="6" rx="3"/><rect x="48" y="346" width="26" height="6" rx="3"/><rect x="96" y="346" width="26" height="6" rx="3"/><rect x="144" y="346" width="26" height="6" rx="3"/><rect x="192" y="346" width="26" height="6" rx="3"/><rect x="240" y="346" width="26" height="6" rx="3"/><rect x="288" y="346" width="26" height="6" rx="3"/><rect x="336" y="346" width="26" height="6" rx="3"/><rect x="384" y="346" width="26" height="6" rx="3"/></g></g>
    <!-- scooter + baker + cake box -->
    <g class="ride"><g class="bump">
      <ellipse cx="85" cy="352" rx="62" ry="6" fill="#2A1A24" opacity=".15"/>
      <!-- cake box -->
      <g><rect x="22" y="222" width="52" height="40" rx="6" fill="#F59BB0"/><rect x="22" y="222" width="52" height="10" rx="4" fill="#F8A9BC"/>
        <rect x="44" y="222" width="8" height="40" fill="#fff"/><path d="M48 222q-14-14-20-4 8 6 20 4zM48 222q14-14 20-4-8 6-20 4z" fill="#fff"/></g>
      <!-- scooter body -->
      <path d="M62 300h70l22-60h14" stroke="#B5214F" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <rect x="56" y="262" width="72" height="14" rx="7" fill="#8F1A3E"/>
      <path d="M150 238h28" stroke="#2A1A24" stroke-width="7" stroke-linecap="round"/>
      <rect x="168" y="232" width="14" height="8" rx="4" fill="#F6C94A"/>
      <!-- rider -->
      <rect x="84" y="228" width="36" height="40" rx="14" fill="#B5214F"/>
      <path d="M112 240q22 4 40 0" stroke="#F6CDA8" stroke-width="10" stroke-linecap="round" fill="none"/>
      <path d="M96 266l24 20 8 24" stroke="#5B3A55" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <circle cx="100" cy="206" r="22" fill="#F6CDA8"/>
      <path d="M78 206a22 22 0 0 1 44 0z" fill="#FFFFFF" stroke="#E6E0E4" stroke-width="2"/>
      <circle cx="94" cy="210" r="3.5" fill="#2A1A24"/><circle cx="110" cy="210" r="3.5" fill="#2A1A24"/>
      <ellipse cx="88" cy="218" rx="5" ry="3" fill="#F59BB0" opacity=".8"/><ellipse cx="116" cy="218" rx="5" ry="3" fill="#F59BB0" opacity=".8"/>
      <path d="M96 218q4 5 8 0" stroke="#8F1A3E" stroke-width="2.5" stroke-linecap="round" fill="none"/>
      <!-- wheels -->
      <g class="wheel"><circle cx="62" cy="326" r="24" fill="#2A1A24"/><circle cx="62" cy="326" r="11" fill="#D9D6DC"/><path d="M62 315v22M51 326h22" stroke="#6F6A73" stroke-width="3"/></g>
      <g class="wheel"><circle cx="150" cy="326" r="24" fill="#2A1A24"/><circle cx="150" cy="326" r="11" fill="#D9D6DC"/><path d="M150 315v22M139 326h22" stroke="#6F6A73" stroke-width="3"/></g>
    </g></g>
  </g>

  <!-- ============ SCENE 4: event ============ -->
  <g class="scene s4">
    <rect width="400" height="400" fill="#F8E3EA"/>
    <rect y="310" width="400" height="90" fill="#F6E7B0"/><rect y="310" width="400" height="8" fill="#E9D48A"/>
    <!-- bunting -->
    <path d="M0 58Q200 100 400 58" stroke="#8F1A3E" stroke-width="2" fill="none" opacity=".5"/>
    <g>
      <path class="flag" d="M34 66l16 0-8 20z" fill="#B5214F"/><path class="flag" d="M84 77l16 0-8 20z" fill="#F6C94A"/>
      <path class="flag" d="M134 85l16 0-8 20z" fill="#7DB7C9"/><path class="flag" d="M192 89l16 0-8 20z" fill="#B5214F"/>
      <path class="flag" d="M250 85l16 0-8 20z" fill="#F6C94A"/><path class="flag" d="M300 77l16 0-8 20z" fill="#7DB7C9"/>
      <path class="flag" d="M350 66l16 0-8 20z" fill="#B5214F"/>
    </g>
    <!-- balloons -->
    <g class="balloon"><line x1="40" y1="190" x2="46" y2="270" stroke="#6F5D69" stroke-width="1.5"/><ellipse cx="40" cy="160" rx="22" ry="28" fill="#F06C8D"/></g>
    <g class="balloon b"><line x1="76" y1="170" x2="70" y2="262" stroke="#6F5D69" stroke-width="1.5"/><ellipse cx="76" cy="140" rx="20" ry="26" fill="#F6C94A"/></g>
    <g class="balloon c"><line x1="362" y1="180" x2="356" y2="270" stroke="#6F5D69" stroke-width="1.5"/><ellipse cx="362" cy="150" rx="22" ry="28" fill="#7DB7C9"/></g>
    <!-- table -->
    <rect x="112" y="272" width="176" height="46" fill="#FFFFFF"/>
    <path d="M112 300q11 14 22 0t22 0 22 0 22 0 22 0 22 0 22 0 22 0" fill="#FFFFFF" stroke="#F8E3EA" stroke-width="2"/>
    <rect x="104" y="264" width="192" height="12" rx="6" fill="#B5214F"/>
    <!-- guest left -->
    <g class="cheer">
      <rect x="44" y="262" width="52" height="56" rx="20" fill="#7DB7C9"/>
      <g class="armup"><path d="M50 276q-18-16-12-40" stroke="#E9B88F" stroke-width="10" stroke-linecap="round" fill="none"/></g>
      <g class="armup"><path d="M92 276q18-16 12-40" stroke="#E9B88F" stroke-width="10" stroke-linecap="round" fill="none"/></g>
      <circle cx="70" cy="238" r="24" fill="#E9B88F"/>
      <path d="M46 232q6-24 24-24t24 24q-24-8-48 0z" fill="#4A2E24"/>
      <path d="M58 214l12-34 12 34z" fill="#F6C94A"/><circle cx="70" cy="178" r="5" fill="#B5214F"/>
      <circle cx="62" cy="242" r="3.2" fill="#2A1A24"/><circle cx="78" cy="242" r="3.2" fill="#2A1A24"/>
      <path d="M62 250q8 8 16 0" stroke="#8F1A3E" stroke-width="3" stroke-linecap="round" fill="#fff"/>
      <ellipse cx="55" cy="250" rx="4.5" ry="3" fill="#F59BB0" opacity=".8"/><ellipse cx="85" cy="250" rx="4.5" ry="3" fill="#F59BB0" opacity=".8"/>
    </g>
    <!-- guest right -->
    <g class="cheer" style="animation-delay:-.15s">
      <rect x="306" y="266" width="48" height="52" rx="18" fill="#F6C94A"/>
      <g class="armup"><path d="M312 278q-16-14-10-36" stroke="#F6CDA8" stroke-width="10" stroke-linecap="round" fill="none"/></g>
      <g class="armup"><path d="M348 278q16-14 10-36" stroke="#F6CDA8" stroke-width="10" stroke-linecap="round" fill="none"/></g>
      <circle cx="330" cy="242" r="22" fill="#F6CDA8"/>
      <path d="M309 238q4-22 21-22t21 22q-21-8-42 0z" fill="#7A4A2A"/>
      <path d="M319 218l11-30 11 30z" fill="#B5214F"/><circle cx="330" cy="187" r="5" fill="#F6C94A"/>
      <circle cx="322" cy="246" r="3" fill="#2A1A24"/><circle cx="338" cy="246" r="3" fill="#2A1A24"/>
      <path d="M322 253q8 8 16 0" stroke="#8F1A3E" stroke-width="3" stroke-linecap="round" fill="#fff"/>
      <ellipse cx="316" cy="253" rx="4" ry="3" fill="#F59BB0" opacity=".8"/><ellipse cx="344" cy="253" rx="4" ry="3" fill="#F59BB0" opacity=".8"/>
    </g>
    <!-- cake box + cake -->
    <rect x="160" y="248" width="80" height="16" rx="3" fill="#F59BB0"/>
    <g class="cake">
      <rect x="170" y="212" width="60" height="38" rx="9" fill="#FFFFFF"/>
      <path d="M170 224q7 11 15 0t15 0 15 0 15 0v-6h-60z" fill="#B5214F"/>
      <rect x="180" y="190" width="40" height="26" rx="8" fill="#FBFBF8"/>
      <path d="M180 200q5 8 10 0t10 0 10 0 10 0" fill="#F8A9BC"/>
      <rect x="187" y="176" width="4" height="16" rx="2" fill="#7DB7C9"/><rect x="198" y="174" width="4" height="18" rx="2" fill="#F6C94A"/><rect x="209" y="176" width="4" height="16" rx="2" fill="#F06C8D"/>
      <ellipse class="flame" cx="189" cy="170" rx="3.4" ry="5.5" fill="#FF9A3C"/><ellipse class="flame" cx="200" cy="168" rx="3.4" ry="5.5" fill="#FF9A3C"/><ellipse class="flame" cx="211" cy="170" rx="3.4" ry="5.5" fill="#FF9A3C"/>
    </g>
    <rect class="lid" x="156" y="240" width="88" height="10" rx="3" fill="#F8A9BC"/>
    <!-- hearts + confetti -->
    <path class="love" d="M150 160c-5-8-16-1-9 7l9 8 9-8c7-8-4-15-9-7z" fill="#F06C8D"/>
    <path class="love" style="animation-delay:1.2s" d="M258 150c-5-8-16-1-9 7l9 8 9-8c7-8-4-15-9-7z" fill="#F06C8D"/>
    <g>
      <rect class="conf" x="120" y="30" width="7" height="12" fill="#F06C8D"/><rect class="conf" style="animation-delay:-.4s" x="160" y="30" width="7" height="12" fill="#F6C94A"/>
      <rect class="conf" style="animation-delay:-.8s" x="205" y="30" width="7" height="12" fill="#7DB7C9"/><rect class="conf" style="animation-delay:-1.2s" x="245" y="30" width="7" height="12" fill="#B5214F"/>
      <rect class="conf" style="animation-delay:-1.6s" x="285" y="30" width="7" height="12" fill="#F6C94A"/><rect class="conf" style="animation-delay:-.2s" x="100" y="30" width="7" height="12" fill="#7DB7C9"/>
      <rect class="conf" style="animation-delay:-1s" x="320" y="30" width="7" height="12" fill="#F06C8D"/><rect class="conf" style="animation-delay:-1.9s" x="184" y="30" width="7" height="12" fill="#B5214F"/>
    </g>
  </g>
</svg>
<figcaption>Illustration only. Not a real bakery, quote or order.</figcaption>
</figure>`;
