import { Module } from '@nestjs/common';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
} from './contracts/network-policy-targets.port';

/** Import this from a module whose runtimes the firewall protects. */
@Module({
  providers: [
    {
      provide: NETWORK_POLICY_TARGETS,
      useFactory: (): NetworkPolicyTargetsPort[] => [],
    },
  ],
  exports: [NETWORK_POLICY_TARGETS],
})
export class NetworkPolicyTargetsModule {}
