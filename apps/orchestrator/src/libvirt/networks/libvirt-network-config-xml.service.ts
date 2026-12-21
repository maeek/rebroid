import { Injectable } from '@nestjs/common';
import {
  NetworkXmlInvalidError,
  type LibvirtNetworkConfigXml,
  type NetworkLiveUpdate,
  type NetworkSettings,
} from '../contracts/libvirt-network-config';
import { XmlParseError } from '../xml/xml-document';
import {
  applyNetworkSettings,
  keepIdentity,
  liveUpdatesBetween,
  readNetworkConfig,
} from './network-config-xml';

/** Parse failures leave the adapter as the contract's own error. */
const translated = <T>(work: () => T): T => {
  try {
    return work();
  } catch (error) {
    if (error instanceof XmlParseError)
      throw new NetworkXmlInvalidError(error.message);
    throw error;
  }
};

/** The network XML codec behind `LIBVIRT_NETWORK_CONFIG_XML`. */
@Injectable()
export class LibvirtNetworkConfigXmlService implements LibvirtNetworkConfigXml {
  readSettings(xml: string): NetworkSettings | null {
    return translated(() => readNetworkConfig(xml).settings);
  }

  applySettings(xml: string, settings: NetworkSettings): string {
    return translated(() => applyNetworkSettings(xml, settings));
  }

  keepIdentity(xml: string, name: string, uuid: string): string | null {
    return translated(() => keepIdentity(xml, name, uuid));
  }

  liveUpdatesBetween(
    live: NetworkSettings,
    next: NetworkSettings,
  ): NetworkLiveUpdate[] | null {
    return liveUpdatesBetween(live, next);
  }
}
