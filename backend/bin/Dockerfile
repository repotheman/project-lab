FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /build
COPY .mvn .mvn
COPY mvnw pom.xml ./
COPY src/main src/main
RUN sh mvnw -B -ntp package -DskipTests

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN mkdir -p /app/private/logos && chown 10001:10001 /app/private/logos && chmod 700 /app/private/logos
COPY --from=build /build/target/labbuddy.jar app.jar
USER 10001:10001
ENTRYPOINT ["java","-jar","app.jar"]
