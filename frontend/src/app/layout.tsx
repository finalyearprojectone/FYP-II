import { Decisions } from '@/components/decision'
import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import './workspace.css'
import './security.css'
import './avatar.css'
import './member-ui.css'
import './loading.css'
const jakarta = localFont({ src: './jakarta.woff2', weight: '200 800', display: 'swap' })
import { AppNavigation } from '@/components/app-navigation'
import { ThemeProvider } from '@/components/theme-provider'

export const metadata: Metadata = {
  title: 'Foundry — Ideas into impact',
  description:
    'Discover student-built projects, discuss meaningful real-world challenges, and find ideas worth building.',
  applicationName: 'Foundry',
  openGraph: { siteName: 'Foundry' },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fafaff' },
    { media: '(prefers-color-scheme: dark)', color: '#101125' },
  ],
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html data-scroll-behavior="smooth" lang="en" suppressHydrationWarning>
      <body className={jakarta.className}>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{const t=localStorage.getItem('foundry-theme');document.documentElement.classList.toggle('dark',t?t==='dark':matchMedia('(prefers-color-scheme:dark)').matches)}catch{}",
          }}
        />
        <ThemeProvider>
          <Decisions>
            <AppNavigation>{children}</AppNavigation>
          </Decisions>
        </ThemeProvider>
        {process.env.VERCEL === '1' && <Analytics />}
      </body>
    </html>
  )
}
