import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import { defaultThemeName, themes } from '@/constants/Theme';
import type { ReactNode } from 'react';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: ReactNode }) {
  // SDK 58 supplies the generated web styles and hydration scripts through this context.
  const { headNodes, bodyNodes, htmlAttributes, bodyAttributes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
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
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}

const webStyles = `
  body { background-color: ${themes[defaultThemeName].colors.background}; }
  #root input[data-testid="journal-cover-password"] { caret-color: #4C3329; }
  /* Web modals can render outside #root. Scope this to shared fields wherever they mount. */
  [data-theme-field="standard"] {
    -webkit-appearance: none !important;
    -moz-appearance: none !important;
    appearance: none !important;
    -webkit-tap-highlight-color: transparent;
    outline: none !important;
    outline-offset: -2px;
    box-shadow: none !important;
  }
  #root :is(input, textarea):not([data-theme-field="standard"]):is(:focus, :focus-visible) {
    outline: none !important;
    box-shadow: none !important;
  }
`;
