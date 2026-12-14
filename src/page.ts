import { createHead, renderSSRHead } from '@unhead/vue/server'
import { useHead } from '@unhead/vue'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { profileUrl, SITE } from './config.js'

export interface Profile {
  name: string
  description: string
  ways: { kind: string; link: string; note?: string }[]
  avatar?: { ref: { $link: string }; mimeType: string }
}

export interface PageData {
  did: string
  profile: Profile
  image: string
  publication?: string
}

const labels: Record<string, string> = { donate: 'Donate', provide: 'Provide', shoppingList: 'Shopping list' }

const style = `
body { margin: 0 auto; max-width: 36rem; padding: 1.5rem; background: #660066; color: #ffffff; font-family: system-ui, sans-serif; line-height: 1.5; }
h1 { color: #E8A33D; }
img { width: 8rem; height: 8rem; border-radius: 50%; object-fit: cover; }
.about { white-space: pre-wrap; }
ul { list-style: none; padding: 0; }
li { margin-bottom: 0.75rem; }
li a { display: inline-block; margin-right: 0.5rem; padding: 0.5rem 0.9rem; border-radius: 0.5rem; background: #E8A33D; color: #222222; text-decoration: none; }
footer a { color: #E8A33D; }
`

const ProfilePage = defineComponent({
  props: { data: { type: Object as () => PageData, required: true } },
  setup(props) {
    const { did, profile, image, publication } = props.data
    const url = profileUrl(did)
    useHead({
      htmlAttrs: { lang: 'en' },
      title: `${profile.name} - Kleja`,
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: profile.description },
        { property: 'og:type', content: 'profile' },
        { property: 'og:site_name', content: 'Kleja' },
        { property: 'og:title', content: profile.name },
        { property: 'og:description', content: profile.description },
        { property: 'og:url', content: url },
        { property: 'og:image', content: image },
        { name: 'twitter:card', content: 'summary' },
      ],
      link: [
        { rel: 'canonical', href: url },
        { rel: 'icon', type: 'image/png', href: '/favicon.png' },
        ...(publication ? [{ rel: 'site.standard.publication', href: publication }] : []),
      ] as { rel: 'canonical'; href: string }[],
      style: [{ innerHTML: style }],
      script: [{ innerHTML: `location.replace(${JSON.stringify(`${SITE}/profile/${did}`)})` }],
    })
    return () =>
      h('main', [
        h('img', { src: image, alt: '' }),
        h('h1', profile.name),
        h('p', { class: 'about' }, profile.description),
        h(
          'ul',
          profile.ways.map((way) =>
            h('li', [
              h(
                'a',
                { href: /^https?:\/\//i.test(way.link) ? way.link : undefined, rel: 'noopener noreferrer' },
                labels[way.kind] ?? way.kind,
              ),
              way.note,
            ]),
          ),
        ),
        h('footer', [h('a', { href: `${SITE}/beta/` }, 'Kleja')]),
      ])
  },
})

export async function renderProfile(data: PageData): Promise<string> {
  const head = createHead()
  const app = createSSRApp(ProfilePage, { data })
  app.use(head)
  app.config.errorHandler = (error) => {
    throw error
  }
  const body = await renderToString(app)
  const { headTags, htmlAttrs, bodyAttrs } = await renderSSRHead(head)
  return `<!DOCTYPE html><html${htmlAttrs}><head>${headTags}</head><body${bodyAttrs}>${body}</body></html>`
}
