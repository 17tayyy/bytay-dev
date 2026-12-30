// What each project tile shows: its logo, then a real screen of it.
// Marks drawn in currentColor live in src/assets/projects/<slug>/mark.svg;
// logos with their own colours have a light and a dark file in public/projects/<slug>/.

type Themed = { light?: string; dark?: string };

export interface ProjectVisual {
  logo?: Themed;
  screen: Themed | "code";
}

export const projectVisuals: Record<string, ProjectVisual> = {
  intake: { screen: { light: "/projects/intake/screen-light.webp" } },
  kamar: {
    logo: { light: "/projects/kamar/logo.svg", dark: "/projects/kamar/logo.svg" },
    screen: { light: "/projects/kamar/screen-light.webp", dark: "/projects/kamar/screen-dark.webp" },
  },
  ardiq: {
    logo: { light: "/projects/ardiq/logo-light.webp", dark: "/projects/ardiq/logo-dark.webp" },
    screen: "code",
  },
  mothlog: {
    screen: { light: "/projects/mothlog/screen-light.webp", dark: "/projects/mothlog/screen-dark.webp" },
  },
  wong: {
    logo: { light: "/projects/wong/logo-light.svg", dark: "/projects/wong/logo-dark.svg" },
    screen: { light: "/projects/wong/screen-light.webp", dark: "/projects/wong/screen-dark.webp" },
  },
  uatu: { screen: { dark: "/projects/uatu/screen-dark.webp" } },
  "zona-14": { screen: { dark: "/projects/zona-14/screen-dark.webp" } },
};

export const ardiqExample = `from ardiq import Ardiq

app = Ardiq(redis_url="redis://localhost:6379", queue_name="example")


@app.task(max_retries=3)
async def add(a: int, b: int) -> int:
    return a + b


async def main():
    job = await add.enqueue(2, 3)
    print(await job.result(timeout=5))`;
