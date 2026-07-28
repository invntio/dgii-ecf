# Plan: optional gateway configuration from site config and environment

## Objective

Expand the ways an administrator can configure the shared e-CF gateway login
without removing or weakening the existing Desk workflow.

`ECF Gateway Account` remains the primary, supported configuration interface.
Operators who manage deployments through `site_config.json`, environment
variables, or a secret manager such as Infisical may leave individual DocType
fields empty and provide only those values externally.

This proposal applies only to the shared gateway account. Per-company provider
selection, environment, API keys, rate limits, health state, and optional
custom credentials remain in `ECF Provider Settings`.

## Effective configuration contract

Resolve each gateway field independently, using the first non-empty value:

1. `ECF Gateway Account` (Desk)
2. `site_config.json`
3. Environment variable
4. Application default, where one exists

| Effective field | Desk | Site config | Environment | Default |
| --- | --- | --- | --- | --- |
| Email | `email` | `dgii_ecf_gateway.email` | `DGII_ECF_GATEWAY_EMAIL` | None |
| Password | `password` | `dgii_ecf_gateway.password` | `DGII_ECF_GATEWAY_PASSWORD` | None |
| Base URL | `base_url` | `dgii_ecf_gateway.base_url` | `DGII_ECF_GATEWAY_BASE_URL` | `https://ecf.api.mseller.app` |

Resolution is per field, so an operator may keep a visible, non-secret base URL
in Desk while injecting only the password. Empty strings and whitespace-only
strings do not mask a lower-priority source.

The existing company-specific URL override is preserved. Runtime URL
precedence remains:

1. `ECF Provider Settings.base_url`
2. The shared gateway base URL resolved by the table above
3. `https://ecf.api.mseller.app`

The external shared URL therefore applies only when the company's `base_url`
field is empty. Existing records currently receive a default value for that
field, so operators who want the shared fallback must intentionally clear the
company override. This behavior must not be changed silently.

The existing `dgii_ecf_enabled` site feature gate is unchanged. External
gateway credentials must never enable provider traffic by themselves.

## Compatibility and operator experience

- Existing sites require no migration and continue reading all values from the
  DocType.
- Desk remains the easiest setup path for operators who do not use `.env`,
  Infisical, or `site_config.json`.
- The resolver must not copy environment or site-config secrets into the
  DocType, database, logs, exceptions, or API responses.
- `Password` values stored in the DocType continue to be read through
  `get_password()`.
- Per-company `use_custom_credentials` continues to take precedence over the
  shared gateway account and is outside this fallback resolver.
- A partially populated DocType is valid when the effective configuration is
  complete after fallback resolution.
- Process environment variables are shared by every site served by the same
  process. A multi-site bench that needs different gateway accounts per site
  must use each site's `site_config.json` or isolate sites into separate
  processes/containers.

## Implementation steps

### 1. Add a single resolver

Create an immutable gateway configuration value and a helper such as:

```python
resolve_gateway_config(gateway=None) -> GatewayConfig
```

The helper should:

- Safely load `ECF Gateway Account` when a document is not supplied.
- Read the decrypted DocType password without exposing it.
- Read the `dgii_ecf_gateway` mapping from `frappe.conf`.
- Read the three documented environment variables explicitly.
- Normalize empty values and the base URL.
- Apply the field-by-field precedence contract above.
- Return data without mutating or saving the DocType.

Keep environment access inside the resolver so tests can patch it and all
runtime callers receive identical behavior.

### 2. Replace direct gateway reads

Use the resolver everywhere the shared gateway is validated or consumed:

- `ECFProviderSettings.validate()`
- `ECFProviderSettings.login_credentials()`
- `get_ecf_readiness()`
- Any future provider health or diagnostics that inspect gateway login data

Do not change `ECFProviderSettings.active_api_key()`: API keys remain
per-company DocType secrets.

### 3. Preserve useful validation

When `use_custom_credentials` is disabled, validation should evaluate the
effective gateway email and password. The settings may therefore be enabled
with an empty `ECF Gateway Account` only when the configured fallbacks make the
effective login complete.

Error messages should identify missing field names and supported sources
without printing values. A connectivity test, if added later, must use the same
resolver.

### 4. Add automated tests

Cover at least:

- Complete DocType configuration.
- Complete `site_config.json` configuration with an empty DocType.
- Complete environment configuration with the other sources empty.
- Field-by-field fallback across all three sources.
- DocType precedence over site config and environment.
- Site-config precedence over environment.
- Empty and whitespace-only values falling through.
- Default base URL when no source provides one.
- Existing `ECF Provider Settings.base_url` precedence over the resolved shared
  gateway URL.
- `validate()`, readiness, and runtime login returning the same effective
  result.
- Custom per-company credentials remaining unchanged.
- Missing effective email or password producing a safe validation error.
- Resolver never saving or mutating the DocType.
- Secret values absent from logs and exception text.

### 5. Update operational documentation

Once implemented:

- Move the examples in `examples/` from proposed to supported status.
- Explain that `.env` is consumed only when the process environment actually
  receives those variables; Frappe does not load an arbitrary `.env` file by
  itself.
- Document Infisical/container injection without prescribing one deployment
  platform.
- Add a migration-free rollback: remove external variables or restore values
  in Desk.

## Example target configurations

See:

- [`examples/site_config.example.json`](../examples/site_config.example.json)
- [`examples/dgii-ecf.env.example`](../examples/dgii-ecf.env.example)

These files document the proposed interface. The fallback variables are not
active until the implementation steps in this plan are completed.

`site_config.json` stores its values as plain text; it does not expand the
password placeholder in the example. A deployment system may render that file,
but the resulting file must remain excluded from version control, restricted
to the service account, and protected in backups. Prefer process-environment
secret injection when all sites in the process share the same gateway account.

## Acceptance criteria

- A site configured only through Desk behaves exactly as before.
- A site can supply the shared gateway login through site config or process
  environment without persisting those fallback secrets in MariaDB.
- Mixed-source configuration follows the documented precedence per field.
- Readiness, validation, and actual provider requests cannot disagree about
  which gateway configuration is effective.
- Company-specific API keys and custom credentials retain their current
  isolation and behavior.
- Tests prove precedence, compatibility, missing-value handling, and secret
  hygiene.

## Out of scope

- Removing `ECF Gateway Account`.
- Moving per-company API keys or provider settings to environment variables.
- Automatically creating or populating DocTypes from external configuration.
- Changing the feature gate, fiscal sequences, delivery state machine, or
  provider protocol.
