## REST CRUD API

A simple Express.js API with full CRUD operations for 2-3 entities.
Use TypeScript throughout with proper types — no 'any' types allowed.

Models: User (id, email, password, createdAt) and one main entity 
(e.g. Product, Note, or Item depending on user request).

Routes needed:
- GET /items — list all items for authenticated user
- POST /items — create new item
- GET /items/:id — get single item
- PUT /items/:id — update item
- DELETE /items/:id — delete item

Auth: JWT middleware on all POST, PUT, DELETE routes. 
Public GET routes allowed without auth.

Architecture:
- Routes file: only defines Express routes, imports controller
- Controller: handles HTTP request/response only, calls service
- Service: contains all business logic, calls repository
- Repository: only Prisma queries, no business logic

Prisma schema: User model + main entity model with userId foreign key.
Add proper relations between User and main entity.
Always include createdAt and updatedAt timestamps on all models.

Error handling: every async function must have try/catch.
Return proper HTTP status codes: 200, 201, 400, 401, 404, 500.

Reference patterns: basic Todo API, Notes API, Products API.


## Auth System

A complete authentication system with JWT access and refresh tokens.
Use TypeScript throughout with strict types.

Models:
- User (id, email, passwordHash, role: ADMIN/USER, 
  refreshToken, createdAt, updatedAt)

Routes:
- POST /auth/register — create new user account
- POST /auth/login — login, return access + refresh tokens
- POST /auth/refresh — exchange refresh token for new access token
- POST /auth/logout — invalidate refresh token
- GET /auth/me — get current user profile (protected)

Services:
- AuthService with methods: register(), login(), 
  refreshTokens(), logout()

JWT rules:
- Access token: 15 minute expiry, signed with JWT_SECRET
- Refresh token: 30 day expiry, stored as hash in database
- Never hardcode secrets — always use process.env.JWT_SECRET

Password rules:
- Hash with bcrypt, cost factor 12
- Never store plain text passwords
- Never return passwordHash in any API response

Role-based access:
- ADMIN role can access all resources
- USER role can only access their own resources

Error handling: return 401 for invalid credentials, 
403 for forbidden, 404 for user not found.

Reference patterns: Passport.js auth, Auth0 flows, JWT best practices.


## Task Manager API

A project and task management backend with team collaboration features.
Use TypeScript throughout with strict types.

Models:
- User (id, email, passwordHash, createdAt)
- Project (id, name, description, ownerId, createdAt, updatedAt)
- Task (id, title, description, status, projectId, 
  assigneeId, dueDate, createdAt, updatedAt)

Task status enum: TODO, IN_PROGRESS, DONE, CANCELLED

Routes needed:
- Full CRUD for Projects: GET, POST, PUT, DELETE /projects
- Full CRUD for Tasks: GET, POST, PUT, DELETE /tasks
- Nested route: GET /projects/:id/tasks — all tasks for a project
- PUT /tasks/:id/status — update task status only
- GET /tasks?assignee=userId — filter tasks by assignee

Business rules (enforce in Service layer, not Controller):
- Only project owner can delete a project
- Any project member can update tasks
- Task status transitions must be validated
- Due date cannot be in the past when creating a task

Prisma relations:
- Project hasMany Tasks (cascade delete tasks when project deleted)
- User hasMany Projects (as owner)
- User hasMany Tasks (as assignee)

Architecture: follow strict C-S-R pattern.
Controllers handle HTTP only.
Services handle all business rules.
Repositories handle all Prisma queries.

Reference patterns: Linear API, Trello backend, Jira REST API.

## E-commerce Backend

A full e-commerce API with products, orders, and cart management.
Use TypeScript throughout with strict types.

Models:
- User (id, email, passwordHash, role: ADMIN/USER, createdAt)
- Category (id, name, description)
- Product (id, name, description, price, stock, 
  categoryId, createdAt, updatedAt)
- Cart (id, userId, createdAt)
- CartItem (id, cartId, productId, quantity)
- Order (id, userId, status, total, createdAt, updatedAt)
- OrderItem (id, orderId, productId, quantity, unitPrice)

Order status enum: PENDING, PAID, SHIPPED, DELIVERED, CANCELLED

Routes needed:
- Products: GET /products (public), POST /products (admin only),
  PUT /products/:id (admin only), DELETE /products/:id (admin only)
- Categories: GET /categories (public), POST /categories (admin only)
- Cart: GET /cart, POST /cart/items, DELETE /cart/items/:id
- Orders: POST /orders (create from cart), GET /orders (my orders),
  GET /orders/:id, PUT /orders/:id/status (admin only)

Business rules (enforce in Service layer):
- Creating an order reduces Product.stock for each item
- Cannot order more than available stock
- Order total calculated in service, never trusted from client
- Only ADMIN can update order status
- Cascade delete OrderItems when Order is deleted
- Cascade delete CartItems when Cart is deleted

Prisma relations:
- Product belongsTo Category
- Cart hasMany CartItems
- CartItem belongsTo Product
- Order hasMany OrderItems
- OrderItem belongsTo Product

Architecture: strict C-S-R pattern.
Controllers handle HTTP only.
Services handle business logic and stock management.
Repositories handle all Prisma queries.

Reference patterns: Shopify API, Stripe checkout flows, 
WooCommerce REST API.


## Blog / CMS API

A content management backend with posts, tags, and author management.
Use TypeScript throughout with strict types.

Models:
- User (id, email, passwordHash, role: ADMIN/AUTHOR/READER, 
  createdAt, updatedAt)
- Post (id, title, body, slug, published, authorId, 
  createdAt, updatedAt)
- Tag (id, name, slug)
- PostTag (postId, tagId) — join table for many-to-many

Routes needed:
- GET /posts — public, paginated (page, limit query params)
- GET /posts/:slug — public, get single post by slug
- POST /posts — auth required (AUTHOR or ADMIN role)
- PUT /posts/:id — author of post or ADMIN only
- DELETE /posts/:id — author of post or ADMIN only
- GET /posts?tag=tagName — filter posts by tag
- GET /tags — public, list all tags
- POST /tags — ADMIN only

Business rules (enforce in Service layer):
- Slug must be unique — auto-generate from title if not provided
- Only author of post or ADMIN can edit or delete post
- Unpublished posts only visible to their author and ADMIN
- Pagination: default 10 posts per page, max 50

Prisma relations:
- Post belongsTo User (as author)
- Post hasMany PostTags
- Tag hasMany PostTags
- Many-to-many Post-Tag through PostTag join table

Architecture: strict C-S-R pattern.
Controllers handle HTTP only.
Services handle slug generation and authorization checks.
Repositories handle paginated Prisma queries.

Reference patterns: Ghost CMS API, Dev.to API, 
WordPress REST API.