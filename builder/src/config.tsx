import type { Config, Data } from "@puckeditor/core"

type HeroProps = {
  eyebrow: string
  heading: string
  text: string
  image: string
  alt: string
  buttonLabel: string
  buttonLink: string
  tone: "navy" | "paper"
  motion: "still" | "rise"
}

type RichTextProps = {
  heading: string
  text: string
  width: "narrow" | "wide"
}

type ImageTextProps = {
  heading: string
  text: string
  image: string
  alt: string
  buttonLabel: string
  buttonLink: string
  imageSide: "left" | "right"
}

type VideoProps = {
  heading: string
  text: string
  provider: "youtube" | "vimeo"
  videoId: string
}

type FaqProps = {
  heading: string
  items: { question: string; answer: string }[]
}

type CtaProps = {
  heading: string
  text: string
  buttonLabel: string
  buttonLink: string
  tone: "navy" | "gold"
}

function paragraphs(text: string) {
  return text.split(/\n{2,}|\n/).map((line) => line.trim()).filter(Boolean)
}

function Action({ label, href }: { label: string; href: string }) {
  if (!label || !href) return null
  return <a className="mk-button" href={href}>{label}</a>
}

function Picture({ src, alt }: { src: string; alt: string }) {
  if (!src) return <div className="mk-panel" aria-hidden="true" />
  return <img src={src} alt={alt} />
}

export const config: Config = {
  categories: {
    sections: {
      title: "Sections",
      components: ["Hero", "RichText", "ImageText", "Video", "FAQ", "CTA"],
      defaultExpanded: true,
    },
  },
  components: {
    Hero: {
      label: "Hero",
      fields: {
        eyebrow: { type: "text", label: "Eyebrow" },
        heading: { type: "text", label: "Heading" },
        text: { type: "textarea", label: "Supporting text" },
        image: { type: "text", label: "Image" },
        alt: { type: "text", label: "Alt text" },
        buttonLabel: { type: "text", label: "Button label" },
        buttonLink: { type: "text", label: "Button link" },
        tone: {
          type: "select",
          label: "Color",
          options: [
            { label: "Navy", value: "navy" },
            { label: "Paper", value: "paper" },
          ],
        },
        motion: {
          type: "select",
          label: "Motion",
          options: [
            { label: "Still", value: "still" },
            { label: "Rise", value: "rise" },
          ],
        },
      },
      defaultProps: {
        eyebrow: "CPEXA",
        heading: "Headline",
        text: "Supporting text for this page.",
        image: "",
        alt: "",
        buttonLabel: "Contact CPEXA",
        buttonLink: "/contact",
        tone: "navy",
        motion: "rise",
      },
      render: ({ eyebrow, heading, text, image, alt, buttonLabel, buttonLink, tone, motion }) => (
        <section className={`mk-hero mk-${tone} ${motion === "rise" ? "mk-rise" : ""}`}>
          <div>
            {eyebrow ? <p className="mk-eyebrow">{eyebrow}</p> : null}
            <h1>{heading}</h1>
            {text ? <p>{text}</p> : null}
            <Action label={buttonLabel} href={buttonLink} />
          </div>
          <Picture src={image} alt={alt} />
        </section>
      ),
    },
    RichText: {
      label: "Rich text",
      fields: {
        heading: { type: "text", label: "Heading" },
        text: { type: "textarea", label: "Text" },
        width: {
          type: "select",
          label: "Width",
          options: [
            { label: "Narrow", value: "narrow" },
            { label: "Wide", value: "wide" },
          ],
        },
      },
      defaultProps: { heading: "", text: "Write the paragraph.", width: "narrow" },
      render: ({ heading, text, width }) => (
        <section className={`mk-text mk-${width}`}>
          {heading ? <h2>{heading}</h2> : null}
          {paragraphs(text).map((line) => <p key={line}>{line}</p>)}
        </section>
      ),
    },
    ImageText: {
      label: "Image + text",
      fields: {
        heading: { type: "text", label: "Heading" },
        text: { type: "textarea", label: "Text" },
        image: { type: "text", label: "Image" },
        alt: { type: "text", label: "Alt text" },
        buttonLabel: { type: "text", label: "Button label" },
        buttonLink: { type: "text", label: "Button link" },
        imageSide: {
          type: "select",
          label: "Image side",
          options: [
            { label: "Left", value: "left" },
            { label: "Right", value: "right" },
          ],
        },
      },
      defaultProps: {
        heading: "Image and text",
        text: "Explain the image beside it.",
        image: "",
        alt: "",
        buttonLabel: "",
        buttonLink: "",
        imageSide: "right",
      },
      render: ({ heading, text, image, alt, buttonLabel, buttonLink, imageSide }) => (
        <section className={`mk-split mk-image-${imageSide}`}>
          <Picture src={image} alt={alt} />
          <div>
            <h2>{heading}</h2>
            {paragraphs(text).map((line) => <p key={line}>{line}</p>)}
            <Action label={buttonLabel} href={buttonLink} />
          </div>
        </section>
      ),
    },
    Video: {
      label: "Video",
      fields: {
        heading: { type: "text", label: "Heading" },
        text: { type: "textarea", label: "Text" },
        provider: {
          type: "select",
          label: "Provider",
          options: [
            { label: "YouTube", value: "youtube" },
            { label: "Vimeo", value: "vimeo" },
          ],
        },
        videoId: { type: "text", label: "Video id" },
      },
      defaultProps: { heading: "Watch", text: "", provider: "youtube", videoId: "dQw4w9WgXcQ" },
      render: ({ heading, text, provider, videoId }) => {
        const src = provider === "vimeo"
          ? `https://player.vimeo.com/video/${videoId}`
          : `https://www.youtube-nocookie.com/embed/${videoId}`
        return (
          <section className="mk-video">
            {heading ? <h2>{heading}</h2> : null}
            {text ? <p>{text}</p> : null}
            <iframe src={src} title={heading || "Video"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          </section>
        )
      },
    },
    FAQ: {
      label: "FAQ",
      fields: {
        heading: { type: "text", label: "Heading" },
        items: {
          type: "array",
          label: "Questions",
          arrayFields: {
            question: { type: "text", label: "Question" },
            answer: { type: "textarea", label: "Answer" },
          },
          defaultItemProps: { question: "Question", answer: "Answer" },
          getItemSummary: (item: { question?: string }) => item.question || "Question",
        },
      },
      defaultProps: {
        heading: "Questions",
        items: [{ question: "Who is this for?", answer: "Add the answer in plain text." }],
      },
      render: ({ heading, items }) => (
        <section className="mk-faq">
          <h2>{heading}</h2>
          {(items || []).map((item: { question: string; answer: string }) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      ),
    },
    CTA: {
      label: "Call to action",
      fields: {
        heading: { type: "text", label: "Heading" },
        text: { type: "textarea", label: "Text" },
        buttonLabel: { type: "text", label: "Button label" },
        buttonLink: { type: "text", label: "Button link" },
        tone: {
          type: "select",
          label: "Color",
          options: [
            { label: "Navy", value: "navy" },
            { label: "Gold", value: "gold" },
          ],
        },
      },
      defaultProps: {
        heading: "Take the next step",
        text: "Tell visitors what happens when they continue.",
        buttonLabel: "Contact CPEXA",
        buttonLink: "/contact",
        tone: "gold",
      },
      render: ({ heading, text, buttonLabel, buttonLink, tone }) => (
        <section className={`mk-cta mk-${tone}`}>
          <h2>{heading}</h2>
          {text ? <p>{text}</p> : null}
          <Action label={buttonLabel} href={buttonLink} />
        </section>
      ),
    },
  },
}

export type PageContent = Data
export const emptyContent: PageContent = { root: { props: {} }, content: [] }
