# PRJ 542 Decentralized Safety Registry

## Overview
Solidity smart contract (`contracts/SafetyRegistry.sol`) providing tamper-evident incident logging and verification for emergency distress events aligned with UN SDG 5 safety transparency.

## Interface
- `logIncident(string _userId, string _threatType, string _locationData)`: Increments `incidentCount`, stores `IncidentRecord`, and emits `IncidentLogged`.
- `getIncident(uint256 _id)`: Returns stored `IncidentRecord` struct `{ id, userId, threatType, locationData, timestamp, isVerified }`.
- `event IncidentLogged(uint256 indexed id, string userId, string threatType, string locationData, uint256 timestamp)`.

## Invariants
- `incidentCount` monotonically increases on each call to `logIncident`.
- `getIncident` reverts with `"Record does not exist."` if `_id == 0` or `_id > incidentCount`.

## Side Effects
- Mutates EVM state mapping `incidents`.
- Emits EVM event log `IncidentLogged`.

## Verification
- Solidity Compiler: `solc --bin contracts/SafetyRegistry.sol`
