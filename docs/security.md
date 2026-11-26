# Security Checklist

- Hash passwords with Argon2 or bcrypt.
- Use short-lived access tokens and rotating refresh tokens.
- Store secrets only in deployment environment settings.
- Validate file type by inspecting decoded content, not only filename/MIME.
- Limit upload size and image dimensions; re-encode images safely.
- Avoid arbitrary server-side URL fetching (SSRF).
- Use signed/private asset URLs where needed.
- Protect internal AI calls with service credentials.
- Apply rate limits, request validation and authorization on every resource.
- Keep audit records for privileged operations.
- Set retention and deletion policies for user-uploaded images.
