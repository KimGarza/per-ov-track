# Crimson Rhythm development API

Runs as AWS Lambda behind an API Gateway JWT authorizer backed by the Cognito user pool/client. All routes require a valid Cognito JWT except GET /health (the gateway authorizer also protects /health).

POST /db-test inserts a random UUID tied to the authenticated Cognito subject. GET /db-test returns the latest ten UUIDs for that same subject. No cycle data is written. This is a development smoke test, not a production API. The database migration creates the test table before deployment.

The infrastructure workflow packages this folder with its own npm dependencies, downloads the AWS RDS CA bundle, uploads a versioned ZIP to the private S3 artifact bucket, and deploys Lambda. Lambda connects to Secrets Manager through a paid VPC interface endpoint.

After merge, AWS IAM permissions for the GitHub deployment role must include CloudFormation/EC2 endpoint operations, S3 bucket operations, s3:PutObject, and Lambda/IAM stack operations. SES email/domain verification and SES sandbox restrictions are separate. Review AWS costs (RDS, interface endpoints, Lambda, API Gateway) before enabling.

## Dev account reset

The reset is an operator action separate from schema migrations. It targets only
the dev API Lambda and its configured dev database and Cognito pool. Run it from
a terminal with AWS credentials authorized to invoke the dev API Lambda:

```sh
node scripts/reset-dev-accounts.mjs <AWS_ACCOUNT_ID>
node scripts/reset-dev-accounts.mjs <AWS_ACCOUNT_ID> --apply
```

The first command previews counts. The second previews again and asks for a
typed confirmation before enqueuing any deletion. The database and Cognito are
both scanned, so database-only users and Cognito accounts that never finished
signup can be queued. The existing deletion worker resumes pending jobs. Counts
from the two sources can overlap.

This removes account data through the same cascade as individual deletion.
Schema, shared reference data, deletion tombstones, and hashed free-access
windows remain. Run the preview again to check what remains after the queue has
drained. The reset does not stop concurrent registrations.

### Reset from the local web app

Start the app on `http://localhost:8081`. In another terminal using AWS
credentials authorized to invoke the dev API Lambda, run
`npm run dev:reset-bridge -- <AWS_ACCOUNT_ID>`. On the welcome, sign-in, or
sign-up screen, hold Ctrl and press Space three times. Select **Delete all dev
users** to preview the counts and type **DELETE ALL DEV USERS** to apply.
The bridge binds to loopback, accepts only the configured local web origin, and
keeps AWS credentials in the terminal process. Stop the bridge when finished.

The **Reset Dev Accounts** workflow also supports a manual run on `dev` with
the same typed confirmation. Account wipes are separate from deploys and SQL
migrations.

### Deploy backend changes

**Deploy API** runs for backend changes. It calls **Apply Database Migrations**
before publishing either the API or external relay code. The private migrator
applies only pending SQL. Backend-only changes do not start **Deploy
Environment Infra**. Changes to infrastructure templates still use the infra
workflow to create or update the stacks, including bootstrap for new environments.

The API and database workflows use the environment's existing AWS role. That
role needs `lambda:UpdateFunctionCode` and `lambda:GetFunctionConfiguration` on
the API, relay, and migrator functions, and `lambda:InvokeFunction` on the
migrator and API health check. The workflows do not add IAM permissions.
