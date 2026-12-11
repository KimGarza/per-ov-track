#!/usr/bin/env bash
set -euo pipefail

STACK="crimrhyth-$TARGET_ENV-routing"
TEMPLATE="infra/templates/routing.yml"
OVERRIDES="infra/overrides/$TARGET_ENV/global.json"
export AWS_DEFAULT_REGION=us-east-1

load_routes() {
  local api_id
  api_id=$(aws cloudformation describe-stack-resource --stack-name "$STACK" \
    --logical-resource-id HttpApi --query 'StackResourceDetail.PhysicalResourceId' --output text)
  routes=$(aws apigatewayv2 get-routes --api-id "$api_id" --output json)
}

reset_routes_ready() {
  jq -e '
    .Items as $routes |
    ["start", "verify", "complete"] | all(
      . as $action |
      any($routes[]; .RouteKey == ("POST /auth/password-reset/" + $action) and .AuthorizationType == "NONE")
    )
  ' <<<"$routes" >/dev/null
}

verify_catch_all() {
  if ! jq -e 'any(.Items[]; .RouteKey == "ANY /{proxy+}" and .AuthorizationType == "JWT" and
      (.AuthorizerId // "" | length > 0))' <<<"$routes" >/dev/null; then
    echo "::error::The live API catch-all route must require JWT authorization."
    exit 1
  fi
}

if status=$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query 'Stacks[0].StackStatus' --output text 2>"$RUNNER_TEMP/routing-error"); then
  case "$status" in
    CREATE_COMPLETE|UPDATE_COMPLETE|UPDATE_ROLLBACK_COMPLETE) ;;
    *) echo "::error::$STACK is in status $status; resolve it before deployment."; exit 1 ;;
  esac
  if [[ "$FILES_CHANGED" != true ]]; then
    load_routes
    if reset_routes_ready; then
      verify_catch_all
      echo "$STACK already has the expected route authorization."
      exit 0
    fi
    echo "Password-reset routes are missing or misconfigured. Reconciling $STACK."
  fi
elif ! grep -q 'does not exist' "$RUNNER_TEMP/routing-error"; then
  cat "$RUNNER_TEMP/routing-error"
  exit 1
fi

if ! aws cloudformation list-exports \
  --query "Exports[?Name=='crimrhyth-$TARGET_ENV-ApiFunctionArn'].Name" --output text |
  grep -Fxq "crimrhyth-$TARGET_ENV-ApiFunctionArn"; then
  echo "::notice::SKIP $STACK: Lambda export is missing. Deploy Lambda first."
  exit 0
fi

parameters=$(jq -er '[.Parameters | to_entries[] | "\(.key)=\(.value)"] | join("\n")' "$OVERRIDES")
mapfile -t deploy_parameters <<<"$parameters"
aws cloudformation deploy --template-file "$TEMPLATE" --stack-name "$STACK" \
  --parameter-overrides "${deploy_parameters[@]}" --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset

load_routes
verify_catch_all
if ! reset_routes_ready; then
  # An unchanged template can be a no-op when live resources were edited outside CloudFormation.
  # Only execute the fallback if its change set is limited to the three recovery routes.
  change_set="repair-password-reset-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
  parameters=$(jq -ce '.Parameters | to_entries | map({ParameterKey: .key, ParameterValue: (.value | tostring)})' "$OVERRIDES")
  change_set_id=$(aws cloudformation create-change-set --stack-name "$STACK" \
    --change-set-name "$change_set" --change-set-type UPDATE --deployment-mode REVERT_DRIFT \
    --template-body "file://$TEMPLATE" --parameters "$parameters" --capabilities CAPABILITY_NAMED_IAM \
    --query Id --output text)
  if ! aws cloudformation wait change-set-create-complete --change-set-name "$change_set_id"; then
    aws cloudformation describe-change-set --change-set-name "$change_set_id" --query StatusReason --output text
    aws cloudformation delete-change-set --change-set-name "$change_set_id"
    echo "::error::CloudFormation could not prepare a password-reset route repair."
    exit 1
  fi
  changes=$(aws cloudformation describe-change-set --change-set-name "$change_set_id" --output json)
  if ! jq -e '
    .Changes | length > 0 and all(.[];
      .ResourceChange as $resource |
      $resource.ResourceType == "AWS::ApiGatewayV2::Route" and
      (["PasswordResetStartRoute", "PasswordResetVerifyRoute", "PasswordResetCompleteRoute"] | index($resource.LogicalResourceId) != null) and
      ($resource.Action == "Add" or $resource.Action == "Modify")
    )
  ' <<<"$changes" >/dev/null; then
    aws cloudformation delete-change-set --change-set-name "$change_set_id"
    echo "::error::The repair change set was not limited to password-reset routes."
    exit 1
  fi
  aws cloudformation execute-change-set --change-set-name "$change_set_id"
  aws cloudformation wait stack-update-complete --stack-name "$STACK"
  load_routes
  verify_catch_all
fi

if ! reset_routes_ready; then
  echo "::error::The deployed API still lacks one or more unauthenticated password-reset routes."
  exit 1
fi
echo "Verified all three password-reset routes and JWT authorization on the catch-all."
