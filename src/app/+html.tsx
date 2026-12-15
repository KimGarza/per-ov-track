import { ScrollViewStyleReset } from 'expo-router/html';
import { defaultThemeName, themes } from '@/constants/Theme';
import type { ReactNode } from 'react';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />

        {/*
          Disable body scrolling on web. This makes ScrollView components work closer to how they do on native.
          However, body scrolling is often nice to have for mobile web. If you want to enable it, remove this line.
        */}
        <ScrollViewStyleReset />

        {/* Match the initial app palette before the React tree loads. */}
        <style dangerouslySetInnerHTML={{ __html: webStyles }} />
        {/* Add any additional <head> elements that you want globally available on web... */}
      </head>
      <body>{children}</body>
    </html>
  );
}

const webStyles = `
  body { background-color: ${themes[defaultThemeName].colors.background}; }
  #root :is(input, textarea):focus { outline: none !important; }
  #root :is(input, textarea):focus-visible:not([data-testid="themed-auth-input"]):not([data-testid="journal-paper-input"]) {
    box-shadow: 0 0 0 2px currentColor;
  }
`;
