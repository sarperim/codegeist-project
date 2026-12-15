# Spotify Backstage — Real Architecture Decision Records (ADRs)

## ADR-006: Avoid React.FC and React.SFC in TypeScript Components
Backstage discourages using `React.FC` or `React.SFC` when defining React components in TypeScript due to implicit `children` typing issues and awkward generic component syntax.
- Do: Define React components as standard functions with explicit `Props` interfaces (e.g. `export function MyComponent(props: MyProps)`)
- Do: Declare `children?: ReactNode` explicitly when a component accepts children
- Never use `React.FC` or `React.SFC` for new frontend components
Tags: react, typescript, frontend, component, ui, props

## ADR-011: Plugin Package Structure Convention
All Backstage plugins must follow a strict package separation convention inside the `plugins/` directory so frontend bundles never accidentally import backend Node.js dependencies.
- Do: Place frontend code in `plugins/<name>` and backend code in `plugins/<name>-backend`
- Do: Put shared types and interfaces in `plugins/<name>-common`
- Never mix Express routes or database clients inside frontend plugin packages
- Avoid importing `backend-common` from frontend packages
Tags: plugin, package, monorepo, backend, frontend, architecture

## ADR-012: Use Luxon toLocaleString and Date/Time Presets
To keep date and time rendering consistent and localized across all Backstage plugins, teams must standardize on Luxon formatting presets.
- Do: Use Luxon `DateTime.fromISO(...).toLocaleString(DateTime.DATETIME_MED)` for all UI timestamps
- Never add `moment.js` or `moment` as a new dependency
- Avoid raw `new Date().toString()` for user-facing timestamps
Tags: date, time, timestamp, formatting, luxon, ui, localization

## SEC-014: Use Backstage Identity API for Plugin Authentication
Frontend plugins must authenticate requests using the Backstage `identityApiRef` token flow rather than storing credentials in browser storage.
- Do: Request short-lived tokens through `identityApiRef.getCredentials()`
- Never store API keys or session tokens in `localStorage` or `sessionStorage`
Tags: auth, identity, token, security, plugin, api
