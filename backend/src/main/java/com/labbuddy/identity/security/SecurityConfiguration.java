package com.labbuddy.identity.security;

import com.labbuddy.identity.service.SessionService;
import com.labbuddy.shared.exception.ApiErrors;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
class SecurityConfiguration {
    private static final String[] PUBLIC_GET = {"/api/v1/health", "/internal/live", "/internal/openapi", "/api/v1/auth/csrf"};
    private static final String[] PUBLIC_POST = {"/api/v1/auth/login","/api/v1/auth/reset","/api/v1/auth/logout"};

    @Bean
    SecurityFilterChain security(HttpSecurity http, ApiErrors errors, SessionService sessions) throws Exception {
        return http.authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, PUBLIC_GET).permitAll()
                .requestMatchers(HttpMethod.POST, PUBLIC_POST).permitAll()
                .requestMatchers(HttpMethod.GET, "/api/v1/me","/api/v1/workspace").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/organization","/api/v1/branches","/api/v1/files/{id}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/files").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/employees","/api/v1/permissions","/api/v1/roles").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/employees/{id}/access").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/branches","/api/v1/employees","/api/v1/roles").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/organization","/api/v1/branches/{id}","/api/v1/employees/{id}").authenticated()
                .requestMatchers(HttpMethod.PUT,"/api/v1/employees/{id}/roles","/api/v1/roles/{id}").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/context","/api/v1/auth/lock",
                    "/api/v1/auth/unlock","/api/v1/auth/reauth").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/patients/{id}","/api/v1/doctors").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/patients","/api/v1/patients/search","/api/v1/doctors").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/patients/{id}").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/departments","/api/v1/catalog/tests").authenticated()
                .requestMatchers(HttpMethod.GET,"/api/v1/catalog/tests/{id}/drafts").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/tests/{id}/drafts").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/tests/{id}/duplicate").authenticated()
                .requestMatchers(HttpMethod.POST,"/api/v1/catalog/departments","/api/v1/catalog/tests").authenticated()
                .requestMatchers(HttpMethod.PATCH,"/api/v1/catalog/departments/{id}","/api/v1/catalog/tests/{id}").authenticated()
                .requestMatchers(HttpMethod.GET,
                    "/api/v1/catalog/price-drafts/branches",
                    "/api/v1/catalog/price-drafts/items",
                    "/api/v1/catalog/price-drafts/categories",
                    "/api/v1/catalog/price-drafts/schedules",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/history",
                    "/api/v1/catalog/price-drafts/compare",
                    "/api/v1/catalog/package-drafts",
                    "/api/v1/catalog/package-drafts/available-tests",
                    "/api/v1/catalog/package-drafts/{groupId}/history",
                    "/api/v1/catalog/package-drafts/revisions/{revisionId}/preview",
                    "/api/v1/catalog/package-drafts/{groupId}/diff",
                    "/api/v1/billing/discount-drafts",
                    "/api/v1/billing/discount-drafts/branches",
                    "/api/v1/billing/discount-drafts/restrictions",
                    "/api/v1/billing/discount-drafts/{definitionId}/history",
                    "/api/v1/billing/discount-drafts/{definitionId}/audit").authenticated()
                .requestMatchers(HttpMethod.POST,
                    "/api/v1/catalog/price-drafts/categories",
                    "/api/v1/catalog/price-drafts/schedules",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/preview",
                    "/api/v1/catalog/price-drafts/schedules/{listId}/revisions",
                    "/api/v1/catalog/package-drafts",
                    "/api/v1/catalog/package-drafts/{groupId}/revisions",
                    "/api/v1/billing/discount-drafts",
                    "/api/v1/billing/discount-drafts/{definitionId}/revisions",
                    "/api/v1/billing/discount-drafts/{definitionId}/preview",
                    "/api/v1/billing/discount-drafts/{definitionId}/restrictions",
                    "/api/v1/billing/discount-drafts/restrictions/{restrictionId}/revoke").authenticated()
                .requestMatchers(HttpMethod.PATCH,
                    "/api/v1/catalog/price-drafts/categories/{id}",
                    "/api/v1/catalog/price-drafts/schedules/{listId}",
                    "/api/v1/catalog/package-drafts/{groupId}").authenticated()
                .anyRequest().denyAll())
            .addFilterBefore(new OriginCheck(errors),CsrfFilter.class)
            .addFilterBefore(new TicketFilter(sessions,errors),AnonymousAuthenticationFilter.class)
            .logout(logout -> logout.disable())
            .requestCache(cache -> cache.disable())
            .exceptionHandling(handler -> handler
                .authenticationEntryPoint((request, response, e) -> errors.write(response, HttpStatus.UNAUTHORIZED))
                .accessDeniedHandler((request, response, e) -> errors.write(response, HttpStatus.FORBIDDEN)))
            .build();
    }

    private static class OriginCheck extends OncePerRequestFilter {
        private final ApiErrors errors;
        OriginCheck(ApiErrors errors) { this.errors = errors; }

        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                throws ServletException, IOException {
            String origin = req.getHeader("Origin");
            if (!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod()) && origin != null) {
                String expected = req.getScheme() + "://" + req.getHeader("Host");
                if (!origin.equalsIgnoreCase(expected)) {
                    errors.write(res,HttpStatus.FORBIDDEN);
                    return;
                }
            }
            chain.doFilter(req,res);
        }
    }

    private static class TicketFilter extends OncePerRequestFilter {
        private final SessionService sessions;
        private final ApiErrors errors;
        TicketFilter(SessionService sessions, ApiErrors errors) {
            this.sessions = sessions;
            this.errors = errors;
        }

        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                throws ServletException, IOException {
            String path = req.getServletPath();
            if (!Set.of(PUBLIC_GET).contains(path) && !Set.of(PUBLIC_POST).contains(path)) {
                var access = sessions.resolve(BrowserSession.ticket(req),BrowserSession.host(req));
                if (access != null) {
                    if (access.locked() && !path.equals("/api/v1/auth/unlock")) {
                        errors.write(res,HttpStatus.LOCKED);
                        return;
                    }
                    var context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(access, null, List.of()));
                    SecurityContextHolder.setContext(context);
                }
            }
            chain.doFilter(req,res);
        }
    }
}
