---
name: ground-textures
description: Make the ground, rocks, cockpit and cover pictures look good up close with ComfyUI, other image generators or free scanned textures - when generated pictures are fine and when they would break the game's promise of being real, prompts and settings that work for seamless ground, a tested script that turns any picture into a small tileable detail texture, and how to hand a job to ComfyUI on the user's own computer. Use it whenever ComfyUI, Stable Diffusion, Flux, image generation, AI textures, tileable or seamless textures, Poly Haven, regolith, sand, rock, snow or grass detail, cockpit materials, posters, thumbnails or cover art come up.
---

# Ground textures and pictures

From orbit, real photos do the work. Below about 500 metres they run out: one photo pixel is 10 metres on Earth, 5 on Mars, 20 to 100 on the Moon. The last step, from there to sand grains under the lander, needs a **detail texture**: a small repeating picture that is multiplied with the real colour.

## Decide first: may this be invented?

| Fine | Not fine |
| --- | --- |
| Sand, gravel, dust, rock, snow and grass close up, in grey, coloured by the real photo | A planet or moon map, or "sharpened" planet photos: the generator invents craters and rivers |
| Metal, fabric, screens and stickers in the cockpit | A picture shown as if a spacecraft took it |
| Cover art and posters, labelled as art | Portraits of real astronauts |

The players are told that what they see is real. One invented crater that somebody notices costs more trust than a blurry one.

## First try the free scanned ones

Poly Haven has real scanned surfaces under CC0: no credit needed, already seamless. For rock and sand they are usually better than generated ones.

```bash
curl -s "https://api.polyhaven.com/assets?type=textures&categories=rock"      # list of names
curl -s "https://api.polyhaven.com/files/rock_ground"                          # addresses of every size
```

## Make it small and seamless

```bash
python3 .claude/skills/ground-textures/scripts/detail_texture.py in.png moon_dust.jpg --size 512 --preview check.jpg
```

It cuts a square, removes big light and dark areas, joins the edges, evens out the contrast, and prints how visible the seam is (about 1 is invisible; a normal photo has 3 to 5). Open `check.jpg`, which shows 3 x 3 copies: if one stone catches the eye nine times, choose another picture.

Tested on a scanned rock (1.08 to 0.98) and on a real photo of Mars (3.92 to 1.01).

Budget: 512 x 512, one grey picture per kind of ground, about 100 KB each, at most six kinds. In the shader: blend it in only when a photo pixel is bigger than a few screen pixels, use it at two sizes at once so that the repetition does not show, and let it fade out with distance (`space-graphics` explains `fp`).

## ComfyUI on the user's computer

ComfyUI needs a strong graphics card, so it runs at the user's place, not in a cloud session. This part was not tested here.

- If their computer is connected to the session, ComfyUI answers at `http://127.0.0.1:8188`: send a workflow with `POST /prompt` (`{"prompt": …}`, exported in ComfyUI with "Save (API format)"), ask `GET /history/<id>` until it is done, and fetch the picture with `GET /view?filename=…`.
- If not, write the prompt and settings for them, and let them send the picture back.
- Prompt for ground: `top-down orthographic photo of fine grey lunar regolith, small pebbles, even flat lighting, no shadows, no horizon, no objects, uniform texture, high detail`. Avoid: `perspective, footprints, plants, text, strong shadows, vignette`.
- 1024 x 1024, then the script above. Even light matters most: the game adds its own Sun, and painted shadows would point the wrong way.
- Check the licence of the model. Some allow only non-commercial use.

Other good uses: a cover picture for the page, badge pictures for the passport (one style for all), ideas for the cockpit before building it in Blender (`blender-models`).
