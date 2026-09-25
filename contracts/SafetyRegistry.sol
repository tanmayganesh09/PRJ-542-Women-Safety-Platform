// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract SafetyRegistry {
    struct IncidentRecord {
        uint256 id;
        string userId;
        string threatType;
        string locationData;
        uint256 timestamp;
        bool isVerified;
    }

    uint256 public incidentCount = 0;
    mapping(uint256 => IncidentRecord) public incidents;

    event IncidentLogged(
        uint256 indexed id,
        string userId,
        string threatType,
        string locationData,
        uint256 timestamp
    );

    function logIncident(
        string memory _userId,
        string memory _threatType,
        string memory _locationData
    ) public returns (uint256) {
        incidentCount++;
        incidents[incidentCount] = IncidentRecord(
            incidentCount,
            _userId,
            _threatType,
            _locationData,
            block.timestamp,
            true
        );

        emit IncidentLogged(
            incidentCount,
            _userId,
            _threatType,
            _locationData,
            block.timestamp
        );

        return incidentCount;
    }

    function getIncident(uint256 _id) public view returns (IncidentRecord memory) {
        require(_id > 0 && _id <= incidentCount, "Record does not exist.");
        return incidents[_id];
    }
}