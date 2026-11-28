# Finance Manager

**Personal and shared financial management application.**

Finance Manager is a web application designed to help individuals and shared workspaces organize, monitor, and manage their finances. It provides tools for managing financial accounts, recording income and expenses, tracking transfers, organizing transactions by categories, and monitoring financial balances through a centralized ledger.

The application supports multiple workspaces, role-based permissions, multiple currencies, and financial data isolation between workspaces.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [User Guide](#user-guide)
- [Financial Rules](#financial-rules)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [API Reference](#api-reference)
- [Getting Started](#getting-started)
- [Environment Configuration](#environment-configuration)
- [Available Scripts](#available-scripts)
- [Project Status](#project-status)
- [Security Considerations](#security-considerations)
- [Development Guidelines](#development-guidelines)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

Finance Manager provides a centralized financial management experience with support for individual and collaborative financial organization.

The application is built around three main concepts:

1. **Workspaces:** Isolated financial environments that can be personal or shared with other members.
2. **Accounts:** Financial products and resources used to manage money, debts, and balances.
3. **Transactions and Ledger:** Financial movements recorded through a centralized ledger to maintain consistent account balances.

### Key Capabilities

- Personal and shared financial management.
- Multiple financial accounts and currencies.
- Income, expenses, and account transfers.
- Credit card purchase and payment management.
- Transaction categorization and category distributions.
- Financial ledger and balance tracking.
- Workspace membership and permissions.
- Account and transaction history.
- Financial summaries.

---

## Features

### 1. Authentication and Workspaces

Finance Manager supports authenticated users and multiple independent workspaces.

**Authentication**
- Google authentication using Auth.js.
- Authenticated access to application resources.
- User-specific workspace membership.

**Workspace Management**
- Personal workspaces.
- Shared workspaces.
- Workspace creation and management.
- Workspace membership.
- Workspace invitations and member management.
- Active workspace selection.
- Workspace ownership management.
- Role-based permissions.
- Automatic synchronization of workspace-dependent information when switching workspaces.

**Workspace Roles**

| Role | Description |
|---|---|
| OWNER | Full workspace ownership and administrative control. |
| ADMIN | Workspace administration and management permissions. |
| EDITOR | Permission to work with authorized financial resources. |
| VIEWER | Read-only access to authorized resources. |

Permissions are enforced by the backend, not only by the user interface.

### 2. Account Management

The application supports different types of financial accounts.

**Supported Account Types**

| Account Type | Description |
|---|---|
| Bank Account | Standard bank accounts. |
| Savings Account | Accounts intended for savings. |
| Cash | Physical cash holdings. |
| Digital Wallet | Digital payment and wallet balances. |
| Credit Card | Credit card balances and available credit. |
| Loan Liability | Outstanding loans and financial obligations. |
| Loan Receivable | Money owed to the user. |

**Account Features**
- Create and configure financial accounts.
- Set account names and financial institutions.
- Configure account currencies.
- Register initial balances.
- Configure account visibility.
- Edit account information.
- Archive accounts.
- Track account balances through ledger entries.
- Manage credit card limits and payment information.
- View account details.
- View account-specific transaction history.
- Filter account movements by type, status, and date.
- Paginate transaction history.

Archiving an account does not delete its historical transactions.

### 3. Category Management

Categories help organize income and expenses.

**Features**
- Custom income categories.
- Custom expense categories.
- Subcategories.
- Category icons.
- Category colors.
- Workspace-specific categories.
- Category hierarchy management.
- Category assignment to transactions.
- Multiple category distributions within a transaction.
- Archive and reactivate categories.

### 4. Transaction Management

Transactions represent the financial movements recorded in the application.

**Supported Transaction Types**

| Type | Description |
|---|---|
| Income | Money received into an account. |
| Expense | Money spent from an account. |
| Transfer | Money moved between accounts. |
| Card Purchase | Purchase made using a credit card. |
| Card Interest | Interest charged to a credit card. |
| Card Refund | Refund received against a previous card purchase. |
| Card Payment | Payment from a financial account toward a credit card. |

**Transaction Features**
- Register income.
- Register expenses.
- Register account transfers.
- Register credit card purchases.
- Register credit card interest.
- Register credit card refunds.
- Register credit card payments.
- Support transfers between different currencies.
- Record manual exchange rates.
- Record converted amounts.
- Register transfer fees.
- Assign categories.
- Split transactions across multiple categories.
- Create pending transactions.
- Confirm pending transactions.
- Cancel pending transactions.
- Edit supported pending transactions.
- Soft-delete pending transactions.
- Filter transactions by account, category, type, status, description, and date.
- Paginate transaction results.
- Prevent duplicate submissions through idempotency keys.
- Enforce workspace permissions.

Pending transactions can be edited without changing account balances. Their financial impact is recorded only when confirmed.

### 5. Financial Ledger

The ledger is the source of truth for account balances.

Instead of relying exclusively on transaction documents to calculate balances, Finance Manager records financial movements as ledger entries.

**Ledger Features**
- Centralized financial movement records.
- Automatic ledger entries for confirmed transactions.
- Initial balance entries.
- Income and expense entries.
- Transfer origin and destination entries.
- Transfer fee entries.
- Credit card purchase and interest entries.
- Credit card refund entries.
- Credit card payment entries.
- Balance adjustments.
- Reversal entries.
- Atomic database operations.
- Idempotency protection.
- Historical financial records.
- Workspace-level data isolation.

Ledger entries preserve the accounting impact of financial movements, including reversals.

Soft deletion or cancellation of pending transactions does not modify historical ledger records.

### 6. Financial Dashboard and Summaries

The financial overview provides information about accounts, credit cards, and monthly financial activity.

**Available Financial Information**
- Total number of active accounts.
- Account grouping by currency.
- Individual account balances.
- Credit card utilization.
- Available credit.
- Total credit card debt.
- Monthly income summaries.
- Monthly expense summaries.
- Monthly transfer fee tracking.
- Monthly total expenses, including transfer fees.
- Monthly financial balance by currency.
- Number of monthly income and expense movements.

Financial balances must be interpreted separately for each currency. The monthly balance is calculated as income minus total expenses, including transfer fees.

**Planned Dashboard Improvements**
- Graphs and visual representations of financial activity.
- Additional dashboard visualizations.
- Extended financial analytics.

### 7. Multi-Currency Support

Finance Manager supports accounts and transactions in different currencies.

**Features**
- Multiple account currencies.
- Currency-specific balances.
- Transfers between accounts with different currencies.
- Manual exchange-rate recording.
- Converted destination amounts.
- Transfer fees recorded in the source currency.

Automatic exchange-rate integration is not currently implemented.

---

## User Guide

This section explains the main application workflows.

### 1. Signing In

1. Open the application.
2. Select the Google authentication option.
3. Complete the authentication process.
4. Access your available workspaces.

Your permissions determine which operations are available.

### 2. Selecting a Workspace

The workspace selector allows you to switch between personal and shared workspaces.

1. Open the workspace selector.
2. Select the desired workspace.
3. Wait for the application to synchronize its information.

Workspace-dependent information is automatically refreshed after switching.

Accounts, transactions, categories, and other financial resources are scoped to the active workspace.

### 3. Managing Accounts

Navigate to the Accounts section.

**Creating an Account**

1. Select the option to create a new account.
2. Choose the account type.
3. Enter the account name.
4. Select the financial institution when applicable.
5. Configure the account currency.
6. Enter the initial balance.
7. Complete any additional account-specific information.
8. Save the account.

**Viewing Account Details**

Select an account from the account list to access its detail page.

The account detail page provides:

- Current balance or outstanding debt.
- Account information.
- Account type and currency.
- Institution information.
- Account opening date.
- Credit card information, when applicable.
- Transaction history.
- Related account information for transfers.
- Transaction categories.
- Category distributions.
- Exchange rate and fee information, when applicable.

**Editing an Account**

Use the account editing action to update the information supported by the application.

**Archiving an Account**

Use the archive action to deactivate an account without deleting its historical financial information.

### 4. Managing Categories

Navigate to the Categories section.

1. Create an income or expense category.
2. Configure its name.
3. Select an icon and color when available.
4. Create subcategories when needed.
5. Save the category.

Categories are associated with their workspace. They can also be archived and reactivated.

### 5. Registering Income

1. Open the transaction registration interface.
2. Select Income.
3. Choose the destination account.
4. Enter the transaction description.
5. Enter the amount.
6. Select the transaction date.
7. Assign a category or distribute the amount across multiple categories.
8. Select the appropriate transaction status.
9. Save the transaction.

### 6. Registering Expenses

1. Open the transaction registration interface.
2. Select Expense.
3. Choose the source account.
4. Enter the transaction description.
5. Enter the amount.
6. Select the transaction date.
7. Assign a category or distribute the amount across multiple categories.
8. Select the appropriate transaction status.
9. Save the transaction.

### 7. Registering Transfers

Transfers move money between two financial accounts.

1. Open the transaction registration interface.
2. Select Transfer.
3. Choose the source account.
4. Choose the destination account.
5. Enter the amount to debit from the source account.
6. Enter the amount to credit to the destination account.
7. Configure the exchange information when the accounts use different currencies.
8. Register a transfer fee when applicable.
9. Enter the description and date.
10. Save the transfer.

A transfer is represented as one transaction with corresponding ledger movements for its source and destination accounts.

### 8. Managing Credit Card Movements

Finance Manager distinguishes credit card purchases, interest, refunds, and payments.

**Card Purchase**

A purchase is registered against the credit card account. When confirmed, it increases the outstanding credit card balance.

**Card Interest**

Interest charges are recorded against the credit card and increase its outstanding balance.

**Card Refund**

A refund is associated with its original purchase. When confirmed, it records a positive ledger movement against the credit card.

**Card Payment**

A payment records a movement from a source financial account toward a credit card account. It creates corresponding ledger entries for both accounts.

### 9. Managing Transaction Statuses

Transactions support the following statuses:

| Status | Description |
|---|---|
| Pending | The transaction is awaiting confirmation. |
| Confirmed | The transaction has been recorded in the financial ledger. |
| Cancelled | The transaction has been cancelled. |

Pending transactions can be edited, confirmed, or cancelled according to the available permissions and supported transaction types.

Pending transactions can also be soft-deleted where the user has the required permission.

Confirmed and cancelled transactions are not editable through the current transaction management workflow.

### 10. Viewing Transaction History

The account detail page provides a history of movements associated with the selected account.

Available filters include:

- Transaction type.
- Transaction status.
- Start date.
- End date.

The history supports pagination and displays:

- Transaction description.
- Transaction date.
- Related account for transfers.
- Transaction status.
- Transaction amount.
- Category information.
- Category distributions.
- Exchange rate information.
- Transfer fees.

Incoming and outgoing transfers are displayed from the perspective of the selected account.

### 11. Understanding Financial Balances

Account balances are calculated using ledger entries.

The financial overview separates balances by currency. Amounts in different currencies should not be added together without a currency conversion.

Credit card and loan liability balances represent financial obligations rather than available cash.

---

## Financial Rules

Finance Manager follows specific rules to maintain financial consistency.

### Balance Calculation

Account balances are calculated from the sum of their ledger entries.

Initial balances are represented through opening ledger entries when applicable.

### Transaction Confirmation

Pending transactions do not affect account balances until they are confirmed.

Confirmed transactions generate the corresponding ledger entries.

### Transfers

A transfer records movements in both accounts:

- A debit in the source account.
- A credit in the destination account.

For transfers between different currencies, the source and destination amounts are stored separately.

### Transfer Fees

Transfer fees are recorded as separate ledger movements associated with the transfer.

The fee is deducted from the source account and uses the source account's currency.

### Credit Card Movements

Credit card movements follow specific ledger rules:

| Transaction Type | Account | Ledger Impact |
|---|---|---|
| Card Purchase | Credit card | Negative |
| Card Interest | Credit card | Negative |
| Card Refund | Credit card | Positive |
| Card Payment | Source account and credit card | Negative on source; positive on credit card |

Credit card payments are represented by two corresponding ledger movements.

Card refunds reference the original purchase.

### Pending Transactions

Pending transactions do not generate ledger entries.

Confirming a pending transaction records its financial impact. Cancelling or soft-deleting a pending transaction does not change account balances.

### Category Splits

Income and expense transactions can be distributed across multiple categories.

The category distribution represents how the transaction amount is classified.

### Currency Handling

Each account maintains its own currency.

Balances in different currencies are kept separate unless an explicit conversion is applied.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 |
| UI Library | React 19 |
| Language | TypeScript |
| Backend | Next.js API Routes |
| Database | MongoDB Atlas |
| ODM | Mongoose |
| Authentication | Auth.js (NextAuth.js v5) |
| Forms | React Hook Form |
| Form Validation | Zod |
| State Management | Zustand |
| UI Icons | Lucide React |
| Charts | Recharts |
| Styling | SCSS Modules |
| Package Manager | pnpm 10 |
| Code Quality | ESLint |
| Code Formatting | Prettier |
| Deployment | Vercel-compatible Next.js deployment |

### Development Principles

- TypeScript for application development.
- Next.js App Router.
- React client and server components.
- API-based communication.
- Modular application structure.
- SCSS Modules for component-level styling.
- Workspace-scoped data access.
- Centralized financial ledger.
- Backend validation and authorization.

---

## Architecture

Finance Manager follows a modular application structure using Next.js App Router.

The main architectural responsibilities are:

| Layer | Responsibility |
|---|---|
| App Router | Application pages, layouts, and API routes. |
| Components | Reusable user interface elements. |
| Context | Shared client-side application state, including workspace selection. |
| Modules | Domain models and business logic. |
| Lib | Shared infrastructure, authentication, database, and utilities. |
| Types | Shared TypeScript interfaces and types. |

### Main Domain Modules

- Authentication.
- Workspaces.
- Accounts.
- Categories.
- Transactions.
- Credit Card Movements.
- Financial Ledger.

### Data Isolation

Financial resources are associated with a workspace.

Backend operations validate workspace membership and permissions before accessing protected resources.

---

## API Reference

The application exposes REST API endpoints through Next.js Route Handlers.

The API is organized under:

`/api/v1`

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/auth` | Retrieve authenticated user information. |

### Workspaces

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/workspaces` | Retrieve available workspaces. |
| GET | `/api/v1/workspaces/active` | Retrieve the active workspace. |
| POST | `/api/v1/workspaces/active` | Select the active workspace. |

### Accounts

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/accounts` | Retrieve accessible accounts. |
| POST | `/api/v1/accounts` | Create an account. |
| GET | `/api/v1/accounts/summary` | Retrieve account balance summaries. |
| GET | `/api/v1/accounts/[accountId]` | Retrieve account details. |
| PATCH | `/api/v1/accounts/[accountId]` | Update account information. |
| DELETE | `/api/v1/accounts/[accountId]` | Archive an account. |

### Categories

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/categories` | Retrieve categories from the active workspace. |
| POST | `/api/v1/categories` | Create a custom category. |
| PATCH | `/api/v1/categories/[categoryId]` | Update a category or change its status. |

The category listing endpoint supports the `includeArchived` query parameter.

The category update endpoint supports the following fields:

- `name`
- `icon`
- `color`
- `status` (`active` or `archived`)

Category operations require the corresponding workspace permissions.

### Transactions

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/transactions` | Retrieve transactions with filtering and pagination. |
| POST | `/api/v1/transactions` | Create a financial transaction. |

The transaction domain supports income, expenses, transfers, and credit card movements.

### Dashboard

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/v1/dashboard/summary` | Retrieve financial dashboard summaries. |

### Transaction Query Parameters

The transaction listing endpoint supports:

| Parameter | Description |
|---|---|
| `type` | Filter by transaction type. |
| `status` | Filter by transaction status. |
| `accountId` | Filter by source or destination account. |
| `categoryId` | Filter by category, category split, or transfer fee category. |
| `search` | Search transaction descriptions. |
| `startDate` | Filter transactions from a date. |
| `endDate` | Filter transactions until a date. |
| `page` | Pagination page. |
| `limit` | Number of records per page. |

Dates expressed as `YYYY-MM-DD` are interpreted as full calendar days in the `America/Bogota` timezone.

For exact request and response schemas, refer to the corresponding Route Handlers and service implementations.

---

## Getting Started

### Requirements

Before installing the application, ensure you have:

- Node.js.
- pnpm 10.28.2 or compatible version.
- MongoDB Atlas account or compatible MongoDB instance.
- Google Cloud project with OAuth credentials.

### Installation

Clone the repository:

```bash
git clone https://github.com/KrlozMedina/finance-manager.git
```

Navigate to the project directory:

```bash
cd finance-manager
```

Install dependencies:

```bash
pnpm install
```

### Environment Configuration

Create a `.env.local` file in the project root.

Configure the environment variables required by the application.

These include:

- MongoDB connection configuration.
- Auth.js authentication configuration.
- Google OAuth client credentials.
- Authentication secrets.
- Application URL configuration, if required.

Use the exact variable names expected by the application's configuration files.

Never commit `.env.local` or expose credentials in the repository.

### Run Development Server

```bash
pnpm dev
```

Open:

`http://localhost:3000`

### Production Build

Generate a production build:

```bash
pnpm build
```

Start the production server:

```bash
pnpm start
```

---

## Available Scripts

The following commands are available in `package.json`:

| Command | Description |
|---|---|
| `pnpm dev` | Start the development server. |
| `pnpm lint` | Run ESLint. |
| `pnpm build` | Generate a production build. |
| `pnpm start` | Start the production server. |

---

## Project Status

Finance Manager is under active development.

### Implemented

- Google authentication.
- Personal and shared workspaces.
- Workspace membership and role-based permissions.
- Active workspace selection.
- Automatic workspace synchronization.
- Financial account management.
- Account details and account history.
- Account balance summaries.
- Category management.
- Category creation, editing, archiving, and reactivation.
- Income and expense registration.
- Category splits.
- Account transfers.
- Multi-currency transfer recording.
- Manual exchange-rate recording.
- Transfer fee management.
- Credit card purchase management.
- Credit card interest management.
- Credit card refund management.
- Credit card payment management.
- Pending transaction management.
- Transaction confirmation and cancellation.
- Supported pending transaction editing.
- Pending transaction soft deletion.
- Financial ledger.
- Initial balance tracking.
- Ledger idempotency controls.
- Transaction filtering and pagination.
- Date-range filtering.
- Financial dashboard summaries.
- Credit card balance and utilization summaries.
- Workspace-level data isolation.

### Planned

- Dashboard graphs and visualizations.
- Automatic exchange-rate integration.
- Budget management.
- Recurring transactions.
- Advanced financial reports.
- Advanced financial insights.
- Extended financial analytics.
- Improved transaction reporting and exports.

---

## Security Considerations

Finance Manager handles financial information and follows security-oriented development practices.

- Authentication is required for protected resources.
- Workspace membership is validated on the backend.
- Role-based permissions are enforced by API operations.
- Financial data is scoped to workspaces.
- Sensitive environment variables must remain outside version control.
- Database access is performed through the application backend.
- Transaction operations include validation and idempotency controls.

### Reporting Security Issues

If you discover a security vulnerability, do not publish sensitive details or credentials in a public issue.

Contact the repository maintainer privately with a description of the issue and steps to reproduce it.

---

## Development Guidelines

The project uses the following development conventions:

- TypeScript for application code.
- React components organized by responsibility.
- Next.js App Router conventions.
- SCSS Modules for component styles.
- Modular domain architecture.
- Reusable business logic in service modules.
- Backend validation for incoming API data.
- Workspace permission checks for protected operations.
- Financial calculations based on integer minor currency units.

Before submitting changes, run:

```bash
pnpm lint
pnpm build
```

Both commands should complete successfully.

---

## Contributing

Contributions, suggestions, and bug reports are welcome, provided they comply with the project's license.

### Contribution Workflow

1. Fork the repository.
2. Create a feature branch.
3. Implement your changes.
4. Run linting and production build checks.
5. Commit your changes using descriptive commit messages.
6. Push your branch.
7. Open a Pull Request describing the changes.

### Branch Naming

Suggested branch naming conventions:

- `feat/feature-name`
- `fix/issue-description`
- `refactor/module-name`
- `docs/documentation-update`

### Commit Convention

The project follows Conventional Commits.

Examples:

```bash
feat(accounts): add account details page
fix(workspaces): synchronize account data on workspace change
docs(readme): update project documentation
refactor(transactions): improve transaction services
```

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0**.

You may use, study, modify, and redistribute this software for noncommercial purposes, subject to the terms and conditions of the license.

Commercial use is not permitted without separate permission from the copyright holder.

See the [LICENSE](./LICENSE) file for the complete license terms.

---

## Author

**Carlos Medina**

Full Stack Developer | Control and Automation Engineer

- GitHub: [@KrlozMedina](https://github.com/KrlozMedina)
- Repository: [Finance Manager](https://github.com/KrlozMedina/finance-manager)

---

*Finance Manager — Organize your finances. Understand your money. Make better financial decisions.*
