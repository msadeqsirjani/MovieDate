use anyhow::{anyhow, bail};
use reqwest::{Url, redirect::Policy};
use std::{net::IpAddr, time::Duration};

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(a == 0
                || a == 10
                || a == 127
                || a >= 224
                || (a == 100 && (64..=127).contains(&b))
                || (a == 169 && b == 254)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && (b == 168 || b == 0 || (b == 88 && c == 99)))
                || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
                || (a == 203 && b == 0 && c == 113))
        }
        IpAddr::V6(ip) => {
            if let Some(ip) = ip.to_ipv4_mapped() {
                return public_ip(IpAddr::V4(ip));
            }
            let segments = ip.segments();
            segments[0] & 0xe000 == 0x2000
                && segments[0] != 0x2002
                && !(segments[0] == 0x2001 && (segments[1] < 0x0200 || segments[1] == 0xdb8))
        }
    }
}
pub(super) fn validate_url(url: &Url) -> anyhow::Result<()> {
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || !matches!(url.port_or_known_default(), Some(80 | 443))
    {
        bail!("URL is not allowed");
    }
    Ok(())
}
/// Resolve the URL's host and require every address to be public.
pub(super) async fn public_addresses(url: &Url) -> anyhow::Result<Vec<std::net::SocketAddr>> {
    validate_url(url)?;
    let host = url
        .host_str()
        .ok_or_else(|| anyhow!("URL must have a host"))?
        .trim_matches(['[', ']']);
    let port = url.port_or_known_default().unwrap_or(443);
    let addresses = tokio::time::timeout(
        Duration::from_secs(10),
        tokio::net::lookup_host((host, port)),
    )
    .await
    .map_err(|_| anyhow!("URL DNS lookup timed out"))?
    .map_err(|_| anyhow!("URL host could not be resolved"))?
    .collect::<Vec<_>>();
    if addresses.is_empty() || addresses.iter().any(|address| !public_ip(address.ip())) {
        bail!("URL resolves to a private or restricted network");
    }
    Ok(addresses)
}

pub(super) async fn fetch(mut url: Url) -> anyhow::Result<reqwest::Response> {
    for _ in 0..=5 {
        let addresses = public_addresses(&url).await?;
        let host = url
            .host_str()
            .ok_or_else(|| anyhow!("URL must have a host"))?
            .trim_matches(['[', ']']);
        let client = reqwest::Client::builder()
            .user_agent(concat!(
                "MovieDate/",
                env!("CARGO_PKG_VERSION"),
                " (self-hosted media importer)"
            ))
            .redirect(Policy::none())
            .no_proxy()
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(30))
            .resolve_to_addrs(host, &addresses)
            .build()
            .map_err(|_| anyhow!("Unable to create downloader"))?;
        let response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| anyhow!("Could not download from the URL"))?;
        if response.status().is_redirection() {
            let target = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| anyhow!("Redirect did not provide a destination"))?;
            url = url
                .join(target)
                .map_err(|_| anyhow!("Invalid redirect destination"))?;
            continue;
        }
        if !response.status().is_success() {
            bail!("Media server returned HTTP {}", response.status().as_u16());
        }
        return Ok(response);
    }
    bail!("Too many redirects")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_internal_addresses() {
        for address in [
            "127.0.0.1",
            "10.0.0.1",
            "169.254.169.254",
            "192.168.1.1",
            "100.64.2.1",
            "172.16.0.1",
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "2001:db8::1",
        ] {
            assert!(!public_ip(address.parse().unwrap()), "{address}");
        }
        for address in ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"] {
            assert!(public_ip(address.parse().unwrap()), "{address}");
        }
    }
}
