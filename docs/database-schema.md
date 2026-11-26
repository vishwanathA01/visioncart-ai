# Database Schema

Database: `visioncart_ai`

Collections:
- `users`: profile, email, password hash, role, status, timestamps.
- `products`: name, slug, description, brand/category references, identifiers, attributes, image references, status.
- `brands`: name, slug, website, logo and metadata.
- `categories`: name, slug, parent category and taxonomy metadata.
- `productimages`: product reference, Cloudinary URL/public ID, image role and dimensions.
- `productembeddings`: product/image references, embedding model/version and vector.
- `recognitionjobs`: owner, source image, status, detected objects, model version, duration and errors.
- `recognitionresults`: job/product references, predicted labels, similarity signals, rank and verification state.
- `searchhistories`: owner, query type, job reference and timestamps.
- `apikeys`: tenant/user reference, hashed key, scopes, quota and expiry.
- `subscriptions`: tenant, plan, status and billing provider identifiers.
- `feedback`: job/result reference, correction and user feedback.
- `modelversions`: model family, version, artifact location, dimensions and deployment state.
- `auditlogs`: actor, action, resource, metadata and timestamp.

## Index guidance
- Unique index on normalized user email.
- Unique index on product slug and appropriate compound indexes on category/brand.
- Index barcode/SKU/model number where present.
- Index recognition job owner + createdAt.
- Atlas Vector Search index on embedding vectors; dimensions must match the selected model. Keep model/version filtering in the index metadata.
- Never mix vectors from incompatible embedding models in one logical search space.
