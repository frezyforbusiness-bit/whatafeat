import { normalizeSeed, hashSeed, initials } from "@/lib/artwork-seed";

/** background, pattern, ink */
const PALETTES = [
  ["#ff5c38", "#ffb09a", "#2a0a04"],
  ["#4a67ff", "#aebcff", "#070d33"],
  ["#f2c230", "#fff0b3", "#2b2000"],
  ["#e8508a", "#ffbdd4", "#2e0515"],
  ["#17b085", "#a5f0d6", "#02261b"],
  ["#9159ff", "#d6c1ff", "#160433"],
  ["#f2882b", "#ffd7ab", "#2e1500"],
  ["#2fa9dc", "#b9e8fb", "#03212e"],
] as const;

type Props = {
  /** Artist or track name: the same name always gets the same cover. */
  seed?: string;
  kind?: "artist" | "track";
  src?: string;
  alt?: string;
  className?: string;
};

export function Artwork({ seed = "", kind = "artist", src, alt, className = "" }: Props) {
  const label = alt ?? (seed ? `${seed} artwork` : "artwork");
  // eslint-disable-next-line @next/next/no-img-element -- blob URLs and private redirects
  if (src) return <img src={src} alt={label} className={`cover cover-photo ${className}`} />;

  const name = normalizeSeed(seed);
  const hash = hashSeed(`${kind}:${name}`);
  const [bg, tone, ink] = name ? PALETTES[hash % PALETTES.length] : ["#2a2a2a", "#3a3a3a", "#8a8a8a"];
  const shape = Math.floor(hash / 8);

  return (
    <div role="img" aria-label={label} className={`cover ${className}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true" style={{ display: "block" }}>
        <rect width="100" height="100" fill={bg} />
        {kind === "track" ? (
          <Waveform hash={hash} tone={tone} ink={ink} />
        ) : (
          <>
            <Pattern shape={shape} tone={tone} />
            <text x="50" y="52" fill={ink} fontSize="46" fontWeight="800" letterSpacing="-3" textAnchor="middle" dominantBaseline="central">
              {initials(seed)}
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

function Pattern({ shape, tone }: { shape: number; tone: string }) {
  switch (shape % 4) {
    case 0:
      return (
        <g fill="none" stroke={tone} strokeWidth="5" opacity=".55">
          {[14, 28, 42, 56, 70, 84].map((r) => <circle key={r} cx="88" cy="14" r={r} />)}
        </g>
      );
    case 1:
      return (
        <g stroke={tone} strokeWidth="9" opacity=".45">
          {[-60, -36, -12, 12, 36, 60, 84].map((x) => <path key={x} d={`M${x} 105 L${x + 70} -5`} />)}
        </g>
      );
    case 2:
      return <path d="M0 100 A50 50 0 0 1 100 100 Z M0 0 H50 A50 50 0 0 1 0 50 Z M100 0 V50 A50 50 0 0 1 50 0 Z" fill={tone} opacity=".5" />;
    default:
      return <circle cx="22" cy="80" r="52" fill={tone} opacity=".55" />;
  }
}

function Waveform({ hash, tone, ink }: { hash: number; tone: string; ink: string }) {
  const played = 4 + (hash % 5);
  return (
    <g>
      {waveHeights(hash).map((height, i) => {
        return (
          <rect key={i} x={6 + i * 7} y={50 - height / 2} width="4" height={height} rx="2" fill={i < played ? ink : tone} />
        );
      })}
    </g>
  );
}

function waveHeights(hash: number) {
  const heights: number[] = [];
  let n = hash;
  for (let i = 0; i < 13; i++) {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    heights.push(12 + ((n >>> 16) % 54));
  }
  return heights;
}
