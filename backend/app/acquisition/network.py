"""Connect to a screened numeric address, verify TLS against the original host."""

import asyncio
import ipaddress
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx

from app.acquisition.contracts import AcquisitionError

HOSTS = {"api.github.com", "codeload.github.com"}


async def public_address(host: str) -> str:
    try:
        answers = await asyncio.get_running_loop().getaddrinfo(
            host, 443, family=socket.AF_INET, type=socket.SOCK_STREAM,
        )
    except OSError:
        raise AcquisitionError("network_unavailable") from None
    addresses = [ipaddress.IPv4Address(answer[4][0]) for answer in answers]
    if not addresses:
        raise AcquisitionError("network_unavailable")
    # Python 3.11 and newer releases differ on some IANA special-use ranges.
    special_use = (ipaddress.IPv4Network("192.0.0.0/24"), ipaddress.IPv4Network("192.88.99.0/24"))
    if any(not ip.is_global or ip.is_multicast or ip.is_reserved or any(ip in net for net in special_use)
           for ip in addresses):
        raise AcquisitionError("prohibited_destination")
    return str(addresses[0])


@asynccontextmanager
async def github_request(url: str, timeout: float) -> AsyncIterator[httpx.Response]:
    try:
        logical = httpx.URL(url)
    except httpx.InvalidURL:
        raise AcquisitionError("prohibited_destination") from None
    if (logical.scheme != "https" or logical.host not in HOSTS or logical.port is not None
            or logical.userinfo or logical.query or logical.fragment):
        raise AcquisitionError("prohibited_destination")
    headers = {"Host": logical.host, "User-Agent": "DevTrace-acquisition", "Accept-Encoding": "identity"}
    if logical.host == "api.github.com":
        headers.update({"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
    try:
        # Per-request client prevents reuse of a connection across logical origins
        # sharing an IP, and carries no cookie jar from a preceding redirect.
        async with asyncio.timeout(timeout):
            address = await public_address(logical.host)
            async with httpx.AsyncClient(verify=True, trust_env=False, follow_redirects=False,
                                         timeout=timeout) as client:
                async with client.stream("GET", logical.copy_with(host=address), headers=headers,
                                         extensions={"sni_hostname": logical.host}) as response:
                    yield response
    except (TimeoutError, httpx.TimeoutException):
        raise AcquisitionError("network_timeout") from None
    except (httpx.RemoteProtocolError, httpx.ReadError):
        raise AcquisitionError("incomplete_download") from None
    except httpx.RequestError:
        raise AcquisitionError("network_unavailable") from None
