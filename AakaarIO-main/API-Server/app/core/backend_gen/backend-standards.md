# Backend Coding Standards — Aakaario AI Generator

## API Response Format
Every single endpoint must return responses in this exact format. No exceptions.

Success response:
```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": { }
}
```

Error response:
```json
{
  "success": false,
  "message": "What went wrong",
  "data": null
}
```

## TypeScript Rules
- Never use `any` type anywhere in the code
- Always define interfaces for request bodies and response shapes
- Always use `async/await` — never use `.then()` chains
- Always define return types on every function
- Always use `readonly` for properties that should not change

## Folder Structure
Every generated backend must follow this exact structure:
```
src/
├── routes/          ← only route definitions, import controllers here
├── controllers/     ← only handle HTTP request and response
├── services/        ← only business logic, no HTTP or database code
├── repositories/    ← only Prisma database queries, nothing else
├── middleware/      ← auth, validation, error handling middleware
├── types/           ← TypeScript interfaces and type definitions
├── utils/           ← helper functions like JWT, password hashing
├── config/          ← environment variable loading and validation
app.ts               ← Express app setup
server.ts            ← server entry point
prisma/
└── schema.prisma    ← database schema
```

## Naming Conventions
- Route files: `taskRoutes.ts`
- Controller files: `taskController.ts`
- Service files: `taskService.ts`
- Repository files: `taskRepository.ts`
- Interface names: `ITask`, `ICreateTaskDTO`, `IUpdateTaskDTO`
- Always use camelCase for variables and functions
- Always use PascalCase for classes and interfaces

## Error Handling Rules
- Every async function must have try/catch
- Never let errors bubble up unhandled
- Always use a custom error class with status code and message
- Always return the correct HTTP status code:
  - 200 for success
  - 201 for created
  - 400 for bad request / validation error
  - 401 for unauthorized
  - 403 for forbidden
  - 404 for not found
  - 409 for conflict (e.g. email already exists)
  - 500 for server error

## Input Validation Rules
- Always validate request body before processing
- Always check required fields exist
- Always return 400 with clear message if validation fails
- Never trust user input — always sanitize

## Authentication Rules
- Always load JWT_SECRET from process.env — never hardcode it
- Always check auth token in middleware — not inside controllers
- Always hash passwords with bcrypt before storing
- Never return passwords in any response

## Prisma Rules
- Always use transactions for operations that touch multiple tables
- Always handle Prisma unique constraint errors and return 409
- Always use select to return only needed fields — never return full objects with sensitive data
- Repository functions should only do database operations — no business logic

## Environment Variables
Every generated project must include a .env file with these variables at minimum:
DATABASE_URL=
JWT_SECRET=
JWT_EXPIRES_IN=7d
PORT=3000
NODE_ENV=development

## Required Files Checklist
Every generated backend must include ALL of these:
- prisma/schema.prisma
- src/app.ts
- src/server.ts
- src/config/index.ts
- src/middleware/auth.ts
- src/middleware/errorHandler.ts
- src/utils/jwt.ts
- src/utils/password.ts
- At least one complete route/controller/service/repository set
- .env
- package.json
- tsconfig.json