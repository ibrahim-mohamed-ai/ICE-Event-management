import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: { extend: {
    colors: { ice: { deep:"#073F40",teal:"#08777B",gold:"#D6A943",ivory:"#F7F5EE",ink:"#193B3C",muted:"#718788",line:"#DDE5E1",pale:"#EAF2EF" } },
    boxShadow: { soft:"0 16px 48px rgba(7,63,64,.08)" },
    fontFamily: { sans:["Arial","Tahoma","sans-serif"] }
  }},
  plugins: []
};
export default config;
