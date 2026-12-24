#!/usr/bin/env bash
set -euo pipefail

# Provision OrnaTech DynamoDB tables and SNS topic (uses IAM role / AWS CLI default profile)
AWS_REGION="${AWS_REGION:-ap-south-1}"

echo "Creating OrnaTech DynamoDB tables in region: ${AWS_REGION}"

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_products \
  --attribute-definitions AttributeName=productId,AttributeType=S \
  --key-schema AttributeName=productId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_users \
  --attribute-definitions AttributeName=userId,AttributeType=S \
  --key-schema AttributeName=userId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_wishlist \
  --attribute-definitions \
    AttributeName=userId,AttributeType=S \
    AttributeName=productId,AttributeType=S \
  --key-schema \
    AttributeName=userId,KeyType=HASH \
    AttributeName=productId,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_cart \
  --attribute-definitions \
    AttributeName=userId,AttributeType=S \
    AttributeName=productId,AttributeType=S \
  --key-schema \
    AttributeName=userId,KeyType=HASH \
    AttributeName=productId,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_coupons \
  --attribute-definitions AttributeName=code,AttributeType=S \
  --key-schema AttributeName=code,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_orders \
  --attribute-definitions AttributeName=orderId,AttributeType=S \
  --key-schema AttributeName=orderId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

aws dynamodb create-table \
  --region "${AWS_REGION}" \
  --table-name ornatech_sns_notifications \
  --attribute-definitions AttributeName=notificationId,AttributeType=S \
  --key-schema AttributeName=notificationId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

echo "Creating OrnaTech SNS topic..."
aws sns create-topic \
  --region "${AWS_REGION}" \
  --name ornatech-order-events

echo "Done! Attach aws/iam-policy.json to your EC2 instance profile role."
