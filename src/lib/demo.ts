import { newPipeline, newSource, newWorkspace, uid, type Workspace } from './types';

// Synthetic sample events for the demo workspace. Not real customer data.
const cloudtrail = [
  { eventVersion: '1.08', userIdentity: { type: 'AssumedRole', principalId: 'AROAEXAMPLE:svc-backup', arn: 'arn:aws:sts::111122223333:assumed-role/backup/svc-backup', accountId: '111122223333' }, eventTime: '2026-12-01T10:00:01Z', eventSource: 's3.amazonaws.com', eventName: 'GetObject', awsRegion: 'us-east-1', sourceIPAddress: '10.20.1.15', userAgent: '[aws-sdk-go/1.44.0 (go1.20; linux; amd64)]', requestParameters: { bucketName: 'prod-backups', key: 'db/2026-12-01/part-0001.gz' }, responseElements: null, additionalEventData: { SignatureVersion: 'SigV4', CipherSuite: 'ECDHE-RSA-AES128-GCM-SHA256', bytesTransferredIn: 0, bytesTransferredOut: 52428800 }, requestID: 'A1B2C3D4E5F6', eventID: '7d4f1a2b-0000-4000-8000-000000000001', readOnly: true, resources: [{ type: 'AWS::S3::Object', ARN: 'arn:aws:s3:::prod-backups/db/2026-12-01/part-0001.gz' }], eventType: 'AwsApiCall', managementEvent: false, recipientAccountId: '111122223333', eventCategory: 'Data', tlsDetails: { tlsVersion: 'TLSv1.2', cipherSuite: 'ECDHE-RSA-AES128-GCM-SHA256', clientProvidedHostHeader: 'prod-backups.s3.amazonaws.com' } },
  { eventVersion: '1.08', userIdentity: { type: 'IAMUser', principalId: 'AIDAEXAMPLE', arn: 'arn:aws:iam::111122223333:user/alice', accountId: '111122223333', userName: 'alice' }, eventTime: '2026-12-01T10:00:05Z', eventSource: 'iam.amazonaws.com', eventName: 'CreateAccessKey', awsRegion: 'us-east-1', sourceIPAddress: '203.0.113.50', userAgent: 'console.amazonaws.com', requestParameters: { userName: 'alice' }, responseElements: { accessKey: { userName: 'alice', status: 'Active', accessKeyId: 'AKIAEXAMPLE' } }, requestID: 'B2C3D4E5F6A1', eventID: '7d4f1a2b-0000-4000-8000-000000000002', readOnly: false, eventType: 'AwsApiCall', managementEvent: true, recipientAccountId: '111122223333', eventCategory: 'Management', tlsDetails: { tlsVersion: 'TLSv1.3', cipherSuite: 'TLS_AES_128_GCM_SHA256', clientProvidedHostHeader: 'iam.amazonaws.com' } },
  { eventVersion: '1.08', userIdentity: { type: 'AssumedRole', principalId: 'AROAEXAMPLE:svc-backup', arn: 'arn:aws:sts::111122223333:assumed-role/backup/svc-backup', accountId: '111122223333' }, eventTime: '2026-12-01T10:00:09Z', eventSource: 's3.amazonaws.com', eventName: 'GetObject', awsRegion: 'us-east-1', sourceIPAddress: '10.20.1.15', userAgent: '[aws-sdk-go/1.44.0 (go1.20; linux; amd64)]', requestParameters: { bucketName: 'prod-backups', key: 'db/2026-12-01/part-0002.gz' }, responseElements: null, additionalEventData: { SignatureVersion: 'SigV4', CipherSuite: 'ECDHE-RSA-AES128-GCM-SHA256', bytesTransferredIn: 0, bytesTransferredOut: 52428800 }, requestID: 'C3D4E5F6A1B2', eventID: '7d4f1a2b-0000-4000-8000-000000000003', readOnly: true, resources: [{ type: 'AWS::S3::Object', ARN: 'arn:aws:s3:::prod-backups/db/2026-12-01/part-0002.gz' }], eventType: 'AwsApiCall', managementEvent: false, recipientAccountId: '111122223333', eventCategory: 'Data', tlsDetails: { tlsVersion: 'TLSv1.2', cipherSuite: 'ECDHE-RSA-AES128-GCM-SHA256', clientProvidedHostHeader: 'prod-backups.s3.amazonaws.com' } },
  { eventVersion: '1.08', userIdentity: { type: 'Root', principalId: '111122223333', arn: 'arn:aws:iam::111122223333:root', accountId: '111122223333' }, eventTime: '2026-12-01T10:01:00Z', eventSource: 'signin.amazonaws.com', eventName: 'ConsoleLogin', awsRegion: 'us-east-1', sourceIPAddress: '198.51.100.7', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', requestParameters: null, responseElements: { ConsoleLogin: 'Success' }, additionalEventData: { MFAUsed: 'No', LoginTo: 'https://console.aws.amazon.com/' }, eventID: '7d4f1a2b-0000-4000-8000-000000000004', readOnly: false, eventType: 'AwsConsoleSignIn', managementEvent: true, recipientAccountId: '111122223333', eventCategory: 'Management' },
].map((o) => JSON.stringify(o)).join('\n');

const cefFw = [
  'Dec 01 10:00:01 fw01 CEF:0|AcmeNet|EdgeFirewall|9.1|traffic|TRAFFIC|1|rt=Dec 01 2026 10:00:01 src=10.1.1.20 dst=8.8.8.8 spt=53012 dpt=53 proto=UDP act=allow app=dns-base cs1Label=Rule cs1=allow-dns deviceInboundInterface=ethernet1/2 deviceOutboundInterface=ethernet1/1 in=78 out=142 cnt=1 cs2Label=SessionEndReason cs2=aged-out cs3Label=DeviceGroup cs3=branch-01 cs4Label=Zone cs4=trust cs5Label=DstZone cs5=untrust cn1Label=SessionID cn1=88231 flexString1Label=VSYS flexString1=vsys1',
  'Dec 01 10:00:02 fw01 CEF:0|AcmeNet|EdgeFirewall|9.1|traffic|TRAFFIC|1|rt=Dec 01 2026 10:00:02 src=10.1.1.21 dst=10.2.0.5 spt=51544 dpt=443 proto=TCP act=allow app=ssl cs1Label=Rule cs1=internal-any deviceInboundInterface=ethernet1/2 deviceOutboundInterface=ethernet1/3 in=5120 out=40211 cnt=1 cs2Label=SessionEndReason cs2=tcp-fin cs3Label=DeviceGroup cs3=branch-01 cs4Label=Zone cs4=trust cs5Label=DstZone cs5=dmz cn1Label=SessionID cn1=88232 flexString1Label=VSYS flexString1=vsys1',
  'Dec 01 10:00:03 fw01 CEF:0|AcmeNet|EdgeFirewall|9.1|traffic|TRAFFIC|5|rt=Dec 01 2026 10:00:03 src=198.51.100.23 dst=10.2.0.8 spt=40022 dpt=22 proto=TCP act=deny app=ssh cs1Label=Rule cs1=deny-inbound deviceInboundInterface=ethernet1/1 deviceOutboundInterface=ethernet1/3 in=60 out=0 cnt=1 cs2Label=SessionEndReason cs2=policy-deny cs3Label=DeviceGroup cs3=branch-01 cs4Label=Zone cs4=untrust cs5Label=DstZone cs5=dmz cn1Label=SessionID cn1=88233 flexString1Label=VSYS flexString1=vsys1',
  'Dec 01 10:00:04 fw01 CEF:0|AcmeNet|EdgeFirewall|9.1|traffic|TRAFFIC|1|rt=Dec 01 2026 10:00:04 src=10.1.1.22 dst=8.8.4.4 spt=53013 dpt=53 proto=UDP act=allow app=dns-base cs1Label=Rule cs1=allow-dns deviceInboundInterface=ethernet1/2 deviceOutboundInterface=ethernet1/1 in=80 out=160 cnt=1 cs2Label=SessionEndReason cs2=aged-out cs3Label=DeviceGroup cs3=branch-01 cs4Label=Zone cs4=trust cs5Label=DstZone cs5=untrust cn1Label=SessionID cn1=88234 flexString1Label=VSYS flexString1=vsys1',
].join('\n');

const kvProxy = [
  'time="2026-12-01T10:00:01Z" user=bob src_ip=10.3.4.5 method=GET url="https://cdn.example.net/assets/app.js" status=200 bytes_out=48211 category="Content Delivery" action=allowed user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)" referer="https://portal.example.com/" content_type="application/javascript" policy=default-web',
  'time="2026-12-01T10:00:02Z" user=bob src_ip=10.3.4.5 method=GET url="https://cdn.example.net/assets/logo.png" status=200 bytes_out=9021 category="Content Delivery" action=allowed user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)" referer="https://portal.example.com/" content_type="image/png" policy=default-web',
  'time="2026-12-01T10:00:05Z" user=carol src_ip=10.3.4.9 method=POST url="https://paste.example.org/api/upload" status=403 bytes_out=512 category="File Sharing" action=blocked user_agent="curl/8.4.0" referer="-" content_type="application/json" policy=block-filesharing',
].join('\n');

export function demoWorkspace(): Workspace {
  const ws = newWorkspace('Demo – ACME Corp', 'ACME Corp (demo)');
  ws.costPerGB = 0;
  const cdn = () => [{ id: uid(), field: 'category', op: 'eq' as const, value: 'Content Delivery' }];
  ws.sources = [
    newSource({
      name: 'AWS CloudTrail', vendor: 'AMAZON', product: 'AWS', sample: cloudtrail, catalogId: 'amazon_aws_raw',
      volume: { unit: 'gbday', value: 120 },
      pipelines: [
        newPipeline({ name: 'Management events', destination: 'analytics', conditions: [{ id: uid(), field: 'eventCategory', op: 'eq', value: 'Data' }], droppedFields: ['tlsDetails', 'eventVersion'] }),
        newPipeline({ name: 'S3 data events', destination: 'datalake', conditionMode: 'keep', conditions: [{ id: uid(), field: 'eventCategory', op: 'eq', value: 'Data' }], droppedFields: ['tlsDetails', 'additionalEventData', 'eventVersion', 'requestID', 'userAgent'] }),
      ],
    }),
    newSource({
      name: 'Edge firewall traffic (CEF)', vendor: 'AcmeNet', product: 'EdgeFirewall', sample: cefFw,
      volume: { unit: 'eps', value: 15000 },
      pipelines: [newPipeline({
        name: 'Traffic without DNS', destination: 'analytics',
        droppedFields: ['deviceInboundInterface', 'deviceOutboundInterface', 'flexString1Label', 'flexString1', 'cs3Label', 'cs4Label', 'cs5Label', 'cn1Label', 'cs1Label', 'cs2Label'],
        conditions: [{ id: uid(), field: 'app', op: 'eq', value: 'dns-base' }],
      })],
    }),
    newSource({
      name: 'Web proxy (key=value)', vendor: 'ExampleProxy', product: 'SWG', sample: kvProxy,
      volume: { unit: 'gbday', value: 300 },
      pipelines: [
        newPipeline({ name: 'Security-relevant web', destination: 'analytics', conditions: cdn() }),
        newPipeline({ name: 'CDN traffic (sampled)', destination: 'datalake', conditionMode: 'keep', conditions: cdn(), droppedFields: ['user_agent', 'referer'], samplingRatio: 50 }),
      ],
    }),
  ];
  ws.diagramInitialized = true;
  return ws;
}
