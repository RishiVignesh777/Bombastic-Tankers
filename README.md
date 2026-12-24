# BOMBASTIC TANKERS

A browser-based 3D tank combat simulation built on Three.js — weighty, realistic-flavored combat with travel-time shells, armor facing, and an independent turret, not arcade hitscan. Drive, aim, and flank your way through an open desert battlefield to take out every enemy tank.

![screenshot](<img width="1366" height="768" alt="Screenshot (9)" src="https://github.com/user-attachments/assets/26d58745-ee17-4491-a1dc-0479c8f2e2cd" />
)

## 🎮 Play it

👉 **[Play live here](https://rishivignesh777.github.io/Bombastic-Tankers/)**

## 🕹️ Controls

| Action | Key |
|---|---|
| Drive forward / reverse | `W` / `S` |
| Rotate hull | `A` / `D` |
| Aim turret | Mouse |
| Toggle gunner sight (zoomed view down the barrel) | Right-click |
| Fire main gun | Left-click |

Hull and turret move independently — you can drive one direction while aiming another, tank-style.

## 💥 Combat

- Shells have real flight time and a slight gravity drop — no instant hits, so lead your shots
- A reload timer (3–4 seconds) sits between shots, shown on the HUD
- **Armor facing matters**: front-arc hits do the least damage, side hits more, rear hits the most — for you and for every enemy tank. Flanking is the whole game

## 🤖 Enemies

4–6 AI tanks patrol the battlefield until they spot you, then turn to engage — rotating their turret toward you, firing on their own reload timer with some inaccuracy, and repositioning rather than sitting still. They'll lean on rocks and ridgelines for cover when their gun's on cooldown.

## 🗺️ The arena

Open desert/scrubland terrain — rolling rock formations, ridgelines, craters, and a couple of bunker/wall structures for cover, in an earth-tone military palette.

## 🏆 Win / lose

Destroy every enemy tank for a "Battlefield Secured" screen. Lose your own tank and you get a "Destroyed" screen with a restart button.

## 🛠 Built with

- Google AI Studio
- Three.js, vanilla JavaScript — single HTML file, no build step

## 💻 Run it locally

Since this one's a single HTML file with no build step, there's nothing to install — just download `index.html` from this repo and open it directly in your browser.

## 📄 License

MIT
