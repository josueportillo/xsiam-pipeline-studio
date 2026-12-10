// Links Marketplace modeling-rule packs to the Analytics alerts reference
// (https://cortex-docs.paloaltonetworks.com/analytics-alerts/alerts-by-data-source)
// and to the XDM story types whose mandatory fields must stay mapped.
// Rules are matched in order against "<pack folder> <pack name> <dataset>" (lowercase).

// Mandatory XDM fields, from the Cortex XSIAM docs:
// - network: "How to map network events for analytics" (17 fields)
// - auth:    "How to map authentication events for analytics" (12 fields)
export const STORY_FIELDS = {
  network: [
    'xdm.event.outcome', 'xdm.event.tags', 'xdm.event.type', 'xdm.network.ip_protocol', 'xdm.network.protocol_layers',
    'xdm.source.host.device_id', 'xdm.source.ipv4', 'xdm.source.ipv6', 'xdm.source.is_internal_ip', 'xdm.source.port', 'xdm.source.sent_bytes',
    'xdm.target.host.device_id', 'xdm.target.ipv4', 'xdm.target.ipv6', 'xdm.target.is_internal_ip', 'xdm.target.port', 'xdm.target.sent_bytes',
  ],
  auth: [
    'xdm.auth.service', 'xdm.event.operation', 'xdm.event.original_event_type', 'xdm.event.outcome', 'xdm.event.tags', 'xdm.event.type',
    'xdm.network.ip_protocol', 'xdm.source.ipv4', 'xdm.source.port', 'xdm.source.user.upn', 'xdm.target.ipv4', 'xdm.target.port',
  ],
};

export const CATEGORY_RULES = [
  // Dataset-specific links first (a pack can ship several datasets for different alert sources)
  { match: / msft_azure_raw$/, alertSources: ['Azure Audit Log'], stories: [], kind: 'Cloud audit' },
  { match: / msft_azure_ad_audit_raw$/, alertSources: ['AzureAD Audit Log'], stories: [], kind: 'Identity audit' },
  { match: / msft_azure_ad_raw$/, alertSources: ['AzureAD', 'Azure SignIn Log'], stories: ['auth'], kind: 'Identity' },
  { match: / msft_o365_emails_raw$/, alertSources: ['Microsoft 365 Emails'], stories: [], kind: 'Email' },
  // Third-party VPNs: authentication + network flow (docs: tag VPN logins with both)
  { match: /ivanticonnectsecure|netmotionvpn|f5apm|zscalerzpa|cloudflarezerotrust/, alertSources: ['Third-Party VPNs'], stories: ['network', 'auth'], kind: 'VPN' },
  // Third-party firewalls and other traffic logs mapped as network events
  { match: /checkpointfirewall|ciscoasa|ciscofirepower|fortigate|junipersrx|barracuda_cloudgen_firewall|azurefirewall|huaweifw|sonicwall|watchguardfirebox|cisco-meraki|vmwarensx|ubiquitiunifi/, alertSources: ['Third-Party Firewalls'], stories: ['network'], kind: 'Firewall' },
  { match: /zscaler|squid|symantecbluecoatproxysg|mcafeewebgateway|forcepointswg|menlosecurity|trendmicrointerscan|symanteccloudsecurewebgateway|cisco-umbrella|netskope/, alertSources: ['Third-Party Firewalls'], stories: ['network'], kind: 'Web proxy' },
  { match: /aws_waf|azurewaf|cloudflarewaf|imperva_waf|incapsula|barracudawaf|f5asm|f5bigipawaf|f5ltm|fortinetfortiwebvm|reblazewaf|citrixadc|aws_elb/, alertSources: ['Third-Party Firewalls'], stories: ['network'], kind: 'WAF / load balancer' },
  { match: /azureflowlogs|corelightzeek|riverbedflowgateways|ciscostealthwatch|trendmicrotippingpoint|mcafeensm|extrahop|darktrace|vectra/, alertSources: ['Third-Party Firewalls'], stories: ['network'], kind: 'Network monitoring' },
  // Identity providers
  { match: /^okta |okta_okta|okta_sso/, alertSources: ['Okta', 'Okta Audit Log'], stories: ['auth'], kind: 'Identity' },
  { match: /microsoftentraid|msft_azure_ad/, alertSources: ['AzureAD', 'AzureAD Audit Log', 'Azure SignIn Log'], stories: ['auth'], kind: 'Identity' },
  { match: /duoadminapi/, alertSources: ['Duo'], stories: ['auth'], kind: 'Identity' },
  { match: /onelogin/, alertSources: ['OneLogin'], stories: ['auth'], kind: 'Identity' },
  { match: /oktaauth0|oktaasa|oktaoag|pingfederate|rsasecureid|safenet_trusted_access|secureauth|silverfort|ibmsecurityverify|oracle_iam|microsoftadfs|cisco-ise|hpearubaclearpass|microsoftnps|cyberarkidentity|jumpcloud/, alertSources: [], stories: ['auth'], kind: 'Identity' },
  // Cloud, SaaS and host audit logs (no mandatory story fields documented: all modeled fields are recommended)
  { match: /aws-cloudtrail/, alertSources: ['AWS Audit Log'], stories: [], kind: 'Cloud audit' },
  { match: /googlecloudlogging/, alertSources: ['Gcp Audit Log'], stories: [], kind: 'Cloud audit' },
  { match: /azureeventshub|msft_azure_raw/, alertSources: ['Azure Audit Log'], stories: [], kind: 'Cloud audit' },
  { match: /kubernetes/, alertSources: ['Kubernetes Audit Logs'], stories: [], kind: 'Cloud audit' },
  { match: /office365|o365/, alertSources: ['Office 365 Audit'], stories: [], kind: 'SaaS audit' },
  { match: /^box /, alertSources: ['Box Audit Log'], stories: [], kind: 'SaaS audit' },
  { match: /^dropbox /, alertSources: ['DropBox'], stories: [], kind: 'SaaS audit' },
  { match: /googledrive|googlechrome/, alertSources: ['Google Workspace'], stories: [], kind: 'SaaS audit' },
  { match: /microsoftgraphsecurity/, alertSources: ['Microsoft Graph Logs'], stories: [], kind: 'SaaS audit' },
  { match: /microsoftwindowsevents/, alertSources: ['Windows Event Collector'], stories: [], kind: 'Host' },
  { match: /vmwareesxi/, alertSources: ['VMware virtualization servers syslogs'], stories: [], kind: 'Host' },
];

// Fields that XSIAM uses to stitch events from different sources into one story and to
// attribute them to users and hosts (docs: network 5-tuple stitching, identity analytics on
// user + source IP). Raw columns feeding these are always kept, whatever the story type.
export const STITCH_FIELDS = [
  'xdm.source.ipv4', 'xdm.source.ipv6', 'xdm.source.port', 'xdm.target.ipv4', 'xdm.target.ipv6', 'xdm.target.port', 'xdm.network.ip_protocol',
  'xdm.source.host.ipv4_addresses', 'xdm.source.host.ipv6_addresses', 'xdm.target.host.ipv4_addresses', 'xdm.target.host.ipv6_addresses',
  'xdm.source.host.hostname', 'xdm.target.host.hostname',
  'xdm.source.user.username', 'xdm.source.user.upn', 'xdm.source.user.identifier', 'xdm.target.user.username', 'xdm.target.user.upn', 'xdm.target.user.identifier',
  'xdm.event.type', 'xdm.event.outcome', 'xdm.event.operation', 'xdm.event.original_event_type',
];
