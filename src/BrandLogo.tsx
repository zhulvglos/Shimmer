import { useId } from "react";

// 左上角品牌：Figma「闪念-logo」的渐变 logo（莫比乌斯 N + 圆点，透明底）
// + “闪念”文字；Windows 与手机网页共用。
export function BrandLogo({ size = 20, watermark = false }: { size?: number; watermark?: boolean }) {
  const id = useId();
  return (
    <svg viewBox="0 0 272 272" fill="none" aria-hidden="true" style={{ width: size, height: size, flex: "none" }}>

<g>
<g>
<use href={`#${id}-shape`} fill={watermark ? "currentColor" : `url(#${id}-linear)`}/>
{!watermark && <use href={`#${id}-shape`} fill={`url(#${id}-radial)`}/>}
</g>
<path d="M99.7901 71.264C106.7 71.264 112.302 65.6622 112.302 58.752C112.302 51.8418 106.7 46.24 99.7901 46.24C92.8799 46.24 87.2781 51.8418 87.2781 58.752C87.2781 65.6622 92.8799 71.264 99.7901 71.264Z" fill={watermark ? "currentColor" : `url(#${id}-dot)`}/>
</g>
<defs>
<linearGradient id={`${id}-linear`} x1="40.8" y1="187" x2="195.5" y2="173.4" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.26" stopColor="#CE8FFA"/>
<stop offset="0.43" stopColor="#8E5ED6"/>
<stop offset="0.61" stopColor="#622CEF"/>
<stop offset="0.76" stopColor="#3C36F3"/>
<stop offset="0.86" stopColor="#2456FF"/>
<stop offset="1" stopColor="#4F6BFF"/>
</linearGradient>
<radialGradient id={`${id}-radial`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(211.48 60.86) scale(78.2 126.48)">
<stop stopColor="#73D5FC"/>
<stop offset="0.27" stopColor="#4BC7FC" stopOpacity="0.960784"/>
<stop offset="0.56" stopColor="#0EA8FC" stopOpacity="0.87451"/>
<stop offset="0.83" stopColor="#008DFC" stopOpacity="0.419608"/>
<stop offset="1" stopColor="#008DFC" stopOpacity="0"/>
</radialGradient>
<linearGradient id={`${id}-dot`} x1="95.5401" y1="48.62" x2="106.42" y2="67.32" gradientUnits="userSpaceOnUse">
<stop stopColor="#E8C5FF"/>
<stop offset="0.27" stopColor="#DFA6FC"/>
<stop offset="0.69" stopColor="#8E5ED6"/>
<stop offset="1" stopColor="#7738F2"/>
</linearGradient>
<path id={`${id}-shape`} d="M214.88 59.16C188.068 63.9608 167.379 94.0338 150.62 114.58C135.714 99.3684 121.611 77.6288 99.28 77.86C78.7746 78.591 66.4326 97.7636 57.12 113.56C44.9786 137.19 34.0986 162.421 33.32 190.74C33.4084 203.922 38.0664 220.612 54.06 220.32C82.5656 217.216 104.516 184.46 124.1 164.56L174.76 225.76C192.44 201.8 208.066 177.167 220.32 150.96C228.562 131.23 237.14 111.173 238 88.4C238.289 80.1516 236.83 72.6614 232.56 66.3C227.82 60.7376 222.112 58.6772 214.88 59.16ZM89.76 123.42L120.36 160.14C104.224 176.729 85.8398 201.001 64.6 207.4C59.6564 208.661 56.3618 203.16 56.78 198.56C58.7112 171.173 75.038 145.316 89.76 123.42ZM208.08 72.08C213.078 72.9334 214.367 76.8332 214.88 81.26C212.626 107.467 198.132 132.029 184.62 153.34L154.36 118.32C169.058 101.949 186.449 76.7312 208.08 72.08Z" fillRule="evenodd" clipRule="evenodd"/>
</defs>
    </svg>
  );
}

