package com.labbuddy.dashboard.service;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class OperationsServiceTest {
    @Test void defaultsToSelectedBranch(){
        UUID branch=UUID.randomUUID();
        OperationsService.selected(branch,null);
        OperationsService.selected(branch,List.of(branch));
    }
    @Test void rejectsForeignMixedAndEmptyFilters(){
        UUID branch=UUID.randomUUID(),foreign=UUID.randomUUID();
        for(var filter:List.of(List.of(foreign),List.of(branch,foreign),List.<UUID>of()))
            assertEquals(403,assertThrows(ResponseStatusException.class,
                ()->OperationsService.selected(branch,filter)).getStatusCode().value());
    }
}
