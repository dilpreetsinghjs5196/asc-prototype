import React from 'react';
import OperationsCommandCenter from './OperationsCommandCenter';
import './BusinessAnalysis.css';

const BusinessAnalysis = ({
  surgeries = [],
  allSurgeries = [],
  patients = [],
  operatingRooms = [],
  orBlockSchedule = [],
  blockDefinitions = [],
  roomStaffingWindows = [],
  surgeonsList = [],
  activeFacility = null,
  onNavigate
}) => {
  return (
    <div className="business-analysis-container">
      <OperationsCommandCenter
        surgeries={surgeries}
        allSurgeries={allSurgeries}
        patients={patients}
        operatingRooms={operatingRooms}
        orBlockSchedule={orBlockSchedule}
        blockDefinitions={blockDefinitions}
        roomStaffingWindows={roomStaffingWindows}
        surgeonsList={surgeonsList}
        activeFacility={activeFacility}
        onNavigate={onNavigate}
      />
    </div>
  );
};

export default BusinessAnalysis;
