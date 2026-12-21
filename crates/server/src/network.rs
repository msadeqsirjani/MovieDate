use axum::http::{HeaderMap, header};
use serde::Serialize;
use std::net::{IpAddr, SocketAddr};

#[derive(Clone, Debug, Serialize)]
pub struct AccessUrl {
    pub label: String,
    pub url: String,
}

pub struct Network {
    pub bind: SocketAddr,
    pub addresses: Vec<AccessUrl>,
    /// Optional HTTPS listener so phones on the local network get a secure
    /// context (camera and microphone need one).
    pub https: Option<SocketAddr>,
    pub lan_ips: Vec<IpAddr>,
    public_origin: Option<String>,
}

impl Network {
    pub fn from_env() -> anyhow::Result<Self> {
        let bind: SocketAddr = std::env::var("MOVIEDATE_BIND")
            .unwrap_or_else(|_| "0.0.0.0:8080".into())
            .parse()
            .map_err(|_| anyhow::anyhow!("MOVIEDATE_BIND must be an IP address and port"))?;
        let public_origin = std::env::var("MOVIEDATE_ORIGIN")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(|value| normalize_origin(&value))
            .transpose()?;
        let https_port = match std::env::var("MOVIEDATE_HTTPS_PORT") {
            Ok(value) if matches!(value.trim(), "" | "0" | "off" | "false") => None,
            Ok(value) => Some(value.trim().parse::<u16>().map_err(|_| {
                anyhow::anyhow!("MOVIEDATE_HTTPS_PORT must be a port number or off")
            })?),
            Err(_) => Some(8443),
        };
        let https = https_port
            .filter(|_| !bind.ip().is_loopback())
            .map(|port| SocketAddr::new(bind.ip(), port));
        let mut network = Self {
            bind,
            addresses: Vec::new(),
            https,
            lan_ips: Vec::new(),
            public_origin,
        };
        if let Some(origin) = network.public_origin.clone() {
            network.add("Configured server", origin);
        }
        if let Ok(extra) = std::env::var("MOVIEDATE_EXTRA_ORIGINS") {
            for origin in extra.split(',').filter(|s| !s.trim().is_empty()) {
                network.add("Additional server", normalize_origin(origin)?);
            }
        }

        let port = bind.port();
        if bind.ip().is_unspecified() {
            let mut addresses = if_addrs::get_if_addrs()
                .unwrap_or_default()
                .into_iter()
                .map(|interface| interface.ip())
                .filter(|ip| usable_network_address(*ip, bind.ip()))
                .collect::<Vec<_>>();
            addresses.sort_by_key(|ip| (!matches!(ip, IpAddr::V4(v4) if v4.is_private()), *ip));
            addresses.dedup();
            network.lan_ips = addresses.clone();
            for ip in addresses {
                if let Some(https) = network.https {
                    network.add(
                        "Same network · camera (accept the certificate once)",
                        format!("https://{}", SocketAddr::new(ip, https.port())),
                    );
                }
                network.add(
                    "Same network",
                    format!("http://{}", SocketAddr::new(ip, port)),
                );
            }
        } else if !bind.ip().is_loopback() {
            network.lan_ips = vec![bind.ip()];
            if let Some(https) = network.https {
                network.add(
                    "Same network · camera (accept the certificate once)",
                    format!("https://{https}"),
                );
            }
            network.add("Same network", format!("http://{bind}"));
        }
        if bind.ip().is_unspecified() || bind.ip().is_loopback() {
            if bind.is_ipv4() {
                network.add("This device", format!("http://127.0.0.1:{port}"));
            } else {
                network.add("This device", format!("http://[::1]:{port}"));
            }
            network.add("This device", format!("http://localhost:{port}"));
            if let Some(https) = network.https {
                network.add("This device", format!("https://localhost:{}", https.port()));
            }
        }
        Ok(network)
    }

    fn add(&mut self, label: &str, url: String) {
        let Ok(url) = normalize_origin(&url) else {
            return;
        };
        if !self.addresses.iter().any(|address| address.url == url) {
            self.addresses.push(AccessUrl {
                label: label.into(),
                url,
            });
        }
    }

    pub fn allows(&self, headers: &HeaderMap) -> bool {
        request_origin(headers)
            .is_some_and(|origin| self.addresses.iter().any(|address| address.url == origin))
    }

    pub fn invitation_origin(&self, headers: &HeaderMap) -> &str {
        if let Some(origin) = &self.public_origin {
            return origin;
        }
        if let Some(origin) = request_origin(headers)
            && let Some(address) = self
                .addresses
                .iter()
                .find(|address| address.url == origin && address.label != "This device")
        {
            return &address.url;
        }
        self.addresses
            .first()
            .map(|address| address.url.as_str())
            .unwrap_or("http://127.0.0.1:8080")
    }
}

fn usable_network_address(ip: IpAddr, bind: IpAddr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    match ip {
        IpAddr::V4(ip) => !ip.is_link_local(),
        IpAddr::V6(ip) => bind.is_ipv6() && !ip.is_unicast_link_local(),
    }
}

fn normalize_origin(input: &str) -> anyhow::Result<String> {
    let url = reqwest::Url::parse(input.trim())?;
    anyhow::ensure!(
        matches!(url.scheme(), "http" | "https")
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none(),
        "Origins must be absolute HTTP(S) addresses without paths, credentials, queries or fragments"
    );
    Ok(url.origin().ascii_serialization())
}

pub fn request_origin(headers: &HeaderMap) -> Option<&str> {
    headers.get(header::ORIGIN)?.to_str().ok()
}

pub fn secure_cookie(headers: &HeaderMap) -> bool {
    request_origin(headers).is_some_and(|origin| origin.starts_with("https://"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn origin_normalization_and_validation() {
        assert_eq!(
            normalize_origin("https://example.com:443/").unwrap(),
            "https://example.com"
        );
        assert!(normalize_origin("https://example.com/path").is_err());
        assert!(normalize_origin("https://user@example.com").is_err());
        assert!(normalize_origin("file:///tmp/").is_err());
    }
}
