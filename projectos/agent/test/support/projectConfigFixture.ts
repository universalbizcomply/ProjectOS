/**
 * The committed project configuration a project commits when it LEGITIMATELY uses the metered gatekeeper route.
 *
 * WHY IT EXISTS. The trusted broker refuses any metered call unless the governed project's committed
 * `.projectops/project-config.json` lists `use-openai-gatekeeper-api` in `allowedActions` and does not forbid
 * it (Card 4 option A, GK-01). Every fixture that is meant to REACH the credential stage must therefore commit
 * this file. A fixture that omits it is refused by design, and its assertion would then prove nothing.
 *
 * It names no secret and no address. It is a fixture, not a project's real configuration.
 */
export const ALLOWS_METERED_ROUTE_CONFIG = JSON.stringify(
  {
    projectId: 'projectos',
    allowedActions: ['inspect-repository', 'use-openai-gatekeeper-api'],
    forbiddenActions: ['use-anthropic-api'],
  },
  null,
  2,
);
