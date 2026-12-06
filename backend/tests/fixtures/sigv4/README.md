# SigV4 test vectors

Copied unchanged from the AWS signing test suite in
https://github.com/awslabs/aws-c-auth/tree/fb4ec3c199bacbb7872853eb4c574dd2de9267a2/tests/aws-signing-test-suite/v4
(Apache License 2.0, Copyright Amazon.com, Inc. or its affiliates).

Only header-signed vectors whose paths need no normalisation are used, because
`SigV4Signer` implements the S3 flavour of SigV4 (single URI encoding).
The S3-specific examples are in `tests/php/SigV4Test.php`, taken from
https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
