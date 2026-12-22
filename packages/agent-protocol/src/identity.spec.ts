import { strict as assert } from "node:assert";
import { X509Certificate } from "node:crypto";
import { describe, it } from "node:test";
import { checkAgentCertificate } from "./identity";

/**
 * Made with OpenSSL, because this package cannot write such certificates.
 * They have expired, which must not matter.
 */
const certificate = (base64: string) =>
  new X509Certificate(
    `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`,
  );
const authority =
  certificate(`MIIBbzCCARWgAwIBAgIULlVH1pKHy6nhaGZ85YtIu60l7FIwCgYIKoZIzj0EAwIw
DTELMAkGA1UEAwwCY2EwHhcNMjYxMjIyMDAyNjA2WhcNMjcwMTIxMDAyNjA2WjAN
MQswCQYDVQQDDAJjYTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABOKIsTNIzooO
BQgEQxJIwcSfUouBzW+nMAlu/dKk75znh0FQyG8sdRjSd5UZ+jS35WjGOuQMiN96
QiIRxmykSnKjUzBRMB0GA1UdDgQWBBS+YjcO5IKNAy/GJU3i76dPHMm3fjAfBgNV
HSMEGDAWgBS+YjcO5IKNAy/GJU3i76dPHMm3fjAPBgNVHRMBAf8EBTADAQH/MAoG
CCqGSM49BAMCA0gAMEUCIERF/j7cCdC/WVL6UEPR41hSVI/FuvkN4np6EAGLRi7+
AiEAxE2FPi8b5eOGr9drPlV95YVcoRzBoJjK6L8ZaxBbk3Q=`);
const oneHost =
  certificate(`MIIBfDCCASOgAwIBAgIUBup4q79ruGEGZaUiMar4gCTBqb4wCgYIKoZIzj0EAwIw
DTELMAkGA1UEAwwCY2EwHhcNMjYxMjIyMDAzOTU1WhcNMjYxMjIzMDAzOTU1WjAM
MQowCAYDVQQDDAFoMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEBV6Idy3s4Dsg
YIQ7LHFULegXts0JY0wF3uwkMoksQFStCaS7yKarE2bM/Xm1N2bGvN+C55ZXcPUj
+RN7Jw2/kqNiMGAwHgYDVR0RBBcwFYYTcmVicm9pZDpob3N0Omhvc3QtMTAdBgNV
HQ4EFgQU16b5Af1sfPaniwvYCR+1ETvsiuUwHwYDVR0jBBgwFoAUvmI3DuSCjQMv
xiVN4u+nTxzJt34wCgYIKoZIzj0EAwIDRwAwRAIgIP41e8Zwcv+y9rodMUjxYD+s
drMQkdTR3j698dhHJbECICcrqMS6zsZSZ3HtJlmvtSc0BLuG+KgP0Mg5WyQRzcX9`);
const twoHosts =
  certificate(`MIIBkjCCATigAwIBAgIURlK43MEwxXFsVk/aZ9SHNAZlLPIwCgYIKoZIzj0EAwIw
DTELMAkGA1UEAwwCY2EwHhcNMjYxMjIyMDAzOTU1WhcNMjYxMjIzMDAzOTU1WjAM
MQowCAYDVQQDDAFoMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEWZM6mIbi8uan
B4hnsx/c3rXAt8Pz2KUf0zNaZsS/b4Q8ER71lCsD7avs3yglMeAFIa/lSskPtjoD
J1+QHrBxsqN3MHUwMwYDVR0RBCwwKoYTcmVicm9pZDpob3N0Omhvc3QtMYYTcmVi
cm9pZDpob3N0Omhvc3QtMjAdBgNVHQ4EFgQU7uEEVpjCWG5gOerwAUm7ZmPS+eAw
HwYDVR0jBBgwFoAUvmI3DuSCjQMvxiVN4u+nTxzJt34wCgYIKoZIzj0EAwIDSAAw
RQIhALNbtvTSP56bK+VZYSlO0KKBKnCTYtKtEh57UPAcSKiOAiAYjoNci3oCvPB1
Gc29sP8nR3BeFRpsLPgtv094QCQFDA==`);
const hostAndServer =
  certificate(`MIIBnDCCAUOgAwIBAgIUJSd80+IU2raPffD8mZOHXVaIEJcwCgYIKoZIzj0EAwIw
DTELMAkGA1UEAwwCY2EwHhcNMjYxMjIyMDAzOTU1WhcNMjYxMjIzMDAzOTU1WjAM
MQowCAYDVQQDDAFoMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdopu4NGIAyca
AsvPnN2IadjRC/aIPb7EjJDmy5lG5/0RfXrBNoiOm9xFd86gC6GcYaXIi+RWmxKl
6wzCUkMJ46OBgTB/MD0GA1UdEQQ2MDSGE3JlYnJvaWQ6aG9zdDpob3N0LTGCHW9y
Y2hlc3RyYXRvci5yZWJyb2lkLmludGVybmFsMB0GA1UdDgQWBBQT/h8l0IBth8fb
abNL/cQb0q6uQTAfBgNVHSMEGDAWgBS+YjcO5IKNAy/GJU3i76dPHMm3fjAKBggq
hkjOPQQDAgNHADBEAiAvUuRYyZv/c79PzERaalyEwJy/gmgPyTd3gF0yjGGuqQIg
L5fPoB9CtqJwMURGxJzRC3rvMEIi5KLEQ5QWB7f/ODg=`);
const twoHostsInOneName =
  certificate(`MIIBljCCATugAwIBAgIUVT4+qPhQxipdiwOaYCPUnofOrngwCgYIKoZIzj0EAwIw
DTELMAkGA1UEAwwCY2EwHhcNMjYxMjIyMDAzOTU1WhcNMjYxMjIzMDAzOTU1WjAM
MQowCAYDVQQDDAFoMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEBJeQNhHYQpa8
RSBCllW13lXpB7ID7lwkcd10td5Gt+tjw20klL3FlEx+3xso0buUkMLx4vwfMhlY
VDCqCHx2MKN6MHgwNgYDVR0RBC8wLYYrcmVicm9pZDpob3N0Omhvc3QtMS9VUkk6
cmVicm9pZDpob3N0Omhvc3QtMjAdBgNVHQ4EFgQUzBmBRYLrAmVXdfXf864vlFQr
2B4wHwYDVR0jBBgwFoAUvmI3DuSCjQMvxiVN4u+nTxzJt34wCgYIKoZIzj0EAwID
SQAwRgIhAOwnKCcvjXO0Nj0z277UzXDdUr1Nax0IkUmMmON9TvBZAiEAlOi0Q6QZ
IqcrlDUjSaySk0Ho7FRLT7UakKWXa84JACM=`);

describe("checkAgentCertificate", () => {
  it("takes the host from the certificate's only name", () => {
    const agent = checkAgentCertificate(oneHost, authority);
    assert.equal(agent?.hostId, "host-1");
    assert.match(agent.keyHash, /^[\w-]{43}$/);
  });

  it("refuses a certificate with more than one name", () => {
    for (const peer of [twoHosts, hostAndServer, twoHostsInOneName]) {
      assert.equal(checkAgentCertificate(peer, authority), null);
    }
  });

  it("refuses the authority itself and a certificate of another issuer", () => {
    assert.equal(checkAgentCertificate(authority, authority), null);
    assert.equal(checkAgentCertificate(oneHost, twoHosts), null);
  });
});
